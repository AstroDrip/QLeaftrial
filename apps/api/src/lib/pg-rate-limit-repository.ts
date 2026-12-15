import type { Pool } from "pg";
import { withTransaction } from "./pg-transaction.js";
import { utcTimestamp } from "./pg-values.js";

export type RateLimitBucket = { attempts: number; expiresAt: Date };

/** One upsert locks the conflicting bucket and computes the increment in the database. A denied attempt leaves
 * its timestamps unchanged. A follow-up read in the SAME transaction obtains the locked existing window.
 * No absent-bucket gap between a separate insert and row lock. */
export async function consumeBucket(pool: Pool, limiter: string, keyHash: string, limit: number, now: Date, expiresAt: Date): Promise<{ limited: boolean; expiresAt: Date }> {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 2147483647 || expiresAt <= now) throw new RangeError("Invalid rate limit");
  return withTransaction(pool, async (client) => {
    const result = await client.query<RateLimitBucket>(`
      INSERT INTO public."RateLimitBucket" AS b ("limiter", "keyHash", "attempts", "expiresAt", "updatedAt")
      VALUES ($1, $2, 1, $4::timestamp, $5::timestamp)
      ON CONFLICT ("limiter", "keyHash") DO UPDATE SET
        "attempts" = CASE WHEN b."expiresAt" <= $3::timestamp THEN 1 ELSE b."attempts" + 1 END,
        "expiresAt" = CASE WHEN b."expiresAt" <= $3::timestamp THEN EXCLUDED."expiresAt" ELSE b."expiresAt" END,
        "updatedAt" = EXCLUDED."updatedAt"
      WHERE b."expiresAt" <= $3::timestamp OR b."attempts" < $6
      RETURNING "attempts", "expiresAt"`, [limiter, keyHash, utcTimestamp(now), utcTimestamp(expiresAt), utcTimestamp(new Date()), limit]);
    if (result.rows[0]) return { limited: false, expiresAt: result.rows[0].expiresAt };
    const existing = await client.query<RateLimitBucket>('SELECT "attempts", "expiresAt" FROM public."RateLimitBucket" WHERE "limiter" = $1 AND "keyHash" = $2 FOR UPDATE', [limiter, keyHash]);
    if (!existing.rows[0]) throw new Error("Rate-limit bucket missing after locked upsert");
    return { limited: true, expiresAt: existing.rows[0].expiresAt };
  }, { isolation: "read committed", attempts: 5 });
}

export async function findBucket(pool: Pool, limiter: string, keyHash: string): Promise<RateLimitBucket | null> {
  const result = await pool.query<RateLimitBucket>('SELECT "attempts", "expiresAt" FROM public."RateLimitBucket" WHERE "limiter" = $1 AND "keyHash" = $2', [limiter, keyHash]);
  return result.rows[0] ?? null;
}

export async function deleteBuckets(pool: Pool, limiter: string, keyHash?: string): Promise<void> {
  if (keyHash !== undefined) await pool.query('DELETE FROM public."RateLimitBucket" WHERE "limiter" = $1 AND "keyHash" = $2', [limiter, keyHash]);
  else await pool.query('DELETE FROM public."RateLimitBucket" WHERE "limiter" = $1', [limiter]);
}
