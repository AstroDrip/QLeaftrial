import { afterAll, describe, expect, it } from "vitest";
import { getPool } from "../../src/lib/pg-pool.js";
import { utcTimestamp } from "../../src/lib/pg-values.js";
import { createHmac } from "node:crypto";
import { withTransaction } from "../../src/lib/pg-transaction.js";
import { consumeBucket, deleteBuckets, findBucket } from "../../src/lib/pg-rate-limit-repository.js";
import { clearRateLimit, consumeRateLimit, inspectRateLimit } from "../../src/lib/rate-limit.js";
import { closePool } from "../../src/lib/pg-pool.js";
import { requireRow } from "../sql-fixtures.js";
import type { RateLimitBucketRow } from "../../src/lib/db-rows.js";

describe("direct PostgreSQL foundation", () => {
  afterAll(closePool);

  it("round-trips timestamp without time zone as UTC", async () => {
    const result = await getPool().query<{ value: Date }>("SELECT '2026-12-13 21:45:00'::timestamp AS value");
    expect(result.rows[0].value.toISOString()).toBe("2026-12-13T21:45:00.000Z");
  });

  it("rolls back all changes on a failed transaction", async () => {
    const pool = getPool();
    const limiter = "pg-foundation-rollback-test";
    await expect(withTransaction(pool, async (client) => {
      await client.query('INSERT INTO "RateLimitBucket" ("limiter", "keyHash", "attempts", "expiresAt", "updatedAt") VALUES ($1, $2, $3, $4, $4)', [limiter, "test-hash", 1, utcTimestamp(new Date())]);
      throw new Error("intentional rollback");
    })).rejects.toThrow("intentional rollback");
    const result = await pool.query('SELECT 1 FROM "RateLimitBucket" WHERE "limiter" = $1', [limiter]);
    expect(result.rowCount).toBe(0);
  });

  it("limits concurrent attempts atomically and resets an expired window", async () => {
    const pool = getPool();
    const limiter = "pg-foundation-concurrency-test";
    const hash = "test-hash";
    const now = new Date("2026-12-13T12:00:00Z");
    const end = new Date("2026-12-13T12:01:00Z");
    try {
      const results = await Promise.all(Array.from({ length: 20 }, () => consumeBucket(pool, limiter, hash, 10, now, end)));
      expect(results.filter((result) => !result.limited)).toHaveLength(10);
      expect(await findBucket(pool, limiter, hash)).toEqual({ attempts: 10, expiresAt: end });
      expect(await consumeBucket(pool, limiter, hash, 10, end, new Date("2026-12-13T12:02:00Z"))).toEqual({ limited: false, expiresAt: new Date("2026-12-13T12:02:00Z") });
      expect((await findBucket(pool, limiter, hash))?.attempts).toBe(1);
    } finally {
      await deleteBuckets(pool, limiter);
    }
  });

  it("uses the real PostgreSQL rate limiter without persisting the client address", async () => {
    const policy = { limiter: "pg-api-limiter-test", clientKey: "203.0.113.12", limit: 3, windowMs: 60_000, now: Date.parse("2026-12-13T12:00:00Z") };
    try {
      const results = await Promise.all(Array.from({ length: 10 }, () => consumeRateLimit(policy)));
      expect(results.filter((result) => !result.limited)).toHaveLength(3);
      expect(await inspectRateLimit(policy)).toEqual({ limited: true, retryAfterSeconds: 60 });
      const rows = await getPool().query<{ keyHash: string }>('SELECT "keyHash" FROM "RateLimitBucket" WHERE "limiter" = $1', [policy.limiter]);
      expect(rows.rows).toHaveLength(1);
      expect(rows.rows[0].keyHash).toMatch(/^[a-f0-9]{64}$/);
      expect(rows.rows[0].keyHash).not.toContain(policy.clientKey);
    } finally { await clearRateLimit(policy.limiter); }
  });
  it("round-trips explicit UTC writes through independent queries", async () => {
    const pool = getPool();
    const value = new Date("2026-12-13T21:45:00.123Z");
    const limiter = "pg-foundation-utc-write";
    try {
      await pool.query('INSERT INTO "RateLimitBucket" ("limiter","keyHash","attempts","expiresAt","updatedAt") VALUES ($1,$2,1,$3::timestamp,$3::timestamp)', [limiter, "test", utcTimestamp(value)]);
      expect((await findBucket(pool, limiter, "test"))?.expiresAt.toISOString()).toBe(value.toISOString());
      const legacy = await requireRow<RateLimitBucketRow>('SELECT * FROM public."RateLimitBucket" WHERE limiter=$1 AND "keyHash"=$2',[limiter,"test"]);
      expect(legacy.expiresAt.toISOString()).toBe(value.toISOString());
      expect(legacy.updatedAt.toISOString()).toBe(value.toISOString());
    } finally { await deleteBuckets(pool, limiter); }
  });

  it("serializes independent read/modify/write and atomic SQL writers against the same bucket", async () => {
    const policy = { limiter: "pg-foundation-mixed", clientKey: "fixture", limit: 10, windowMs: 60_000, now: Date.parse("2026-12-13T12:00:00Z") };
    const end = new Date(policy.now + policy.windowMs);
    const keyHash = createHmac("sha256", "qleaves-test-rate-limit-salt-32-bytes").update(`${policy.limiter}\0${policy.clientKey}`).digest("hex");
    async function oldWriter(): Promise<boolean> {
      return withTransaction(getPool(),async tx=>{
        const row=(await tx.query<{attempts:number}>('SELECT attempts FROM public."RateLimitBucket" WHERE limiter=$1 AND "keyHash"=$2',[policy.limiter,keyHash])).rows[0];
        if(row&&row.attempts>=policy.limit)return false;
        await tx.query('INSERT INTO public."RateLimitBucket" (limiter,"keyHash",attempts,"expiresAt","updatedAt") VALUES ($1,$2,1,$3,$4) ON CONFLICT (limiter,"keyHash") DO UPDATE SET attempts=$5,"updatedAt"=$4',[policy.limiter,keyHash,utcTimestamp(end),utcTimestamp(new Date(policy.now)),(row?.attempts??0)+1]);
        return true;
      },{isolation:"serializable",attempts:5});
    }
    try {
      // Seed the key, then mix concurrent read/modify/write and atomic upsert on it.
      expect((await consumeRateLimit(policy)).limited).toBe(false);
      const results = await Promise.all(Array.from({ length: 12 }, (_, i) => i % 3 === 0 ? oldWriter() : consumeRateLimit(policy).then(r => !r.limited)));
      expect(results.filter(Boolean)).toHaveLength(9);
      expect(await findBucket(getPool(), policy.limiter, keyHash)).toEqual({ attempts: 10, expiresAt: end });
    } finally { await clearRateLimit(policy.limiter); }
  });
});
