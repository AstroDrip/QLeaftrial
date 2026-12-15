import { describe, expect, it, vi } from "vitest";
import type { Pool, PoolClient } from "pg";
import { withTransaction } from "../src/lib/pg-transaction.js";
function fixture(fail: string[] = []) {
  const query = vi.fn(async (sql: string) => { if (fail.includes(sql)) throw new Error(sql); return { rows: [] }; });
  const release = vi.fn();
  const client = { query, release } as unknown as PoolClient;
  const pool = { connect: vi.fn(async () => client) } as unknown as Pool;
  return { query, release, client, pool };
}
describe("PostgreSQL transactions", () => {
  it("commits on the same client", async () => {
    const f = fixture();
    expect(await withTransaction(f.pool, async client => { expect(client).toBe(f.client); await client.query("SELECT 1"); return 42; })).toBe(42);
    expect(f.query.mock.calls.map(([sql]) => sql)).toEqual(["BEGIN", "SELECT 1", "COMMIT"]);
    expect(f.release).toHaveBeenCalledWith(false);
  });
  it("rolls back failed writes", async () => {
    const f = fixture(["WRITE"]);
    await expect(withTransaction(f.pool, client => client.query("WRITE"))).rejects.toThrow("WRITE");
    expect(f.query.mock.calls.map(([sql]) => sql)).toEqual(["BEGIN", "WRITE", "ROLLBACK"]);
    expect(f.release).toHaveBeenCalledWith(false);
  });
  it("discards a client if rollback fails", async () => {
    const f = fixture(["WRITE", "ROLLBACK"]);
    await expect(withTransaction(f.pool, client => client.query("WRITE"))).rejects.toThrow("WRITE");
    expect(f.release).toHaveBeenCalledWith(true);
  });
  it("does not retry or roll back an uncertain commit", async () => {
    const f = fixture(["COMMIT"]);
    await expect(withTransaction(f.pool, async () => 1)).rejects.toThrow("COMMIT");
    expect(f.query.mock.calls.map(([sql]) => sql)).toEqual(["BEGIN", "COMMIT"]);
    expect(f.release).toHaveBeenCalledWith(true);
  });
  it("retries only after a successful rollback of a serialization conflict", async () => {
    const f = fixture();
    let count = 0;
    const result = await withTransaction(f.pool, async () => {
      if (++count === 1) throw Object.assign(new Error("serialization"), { code: "40001" });
      return 42;
    }, { attempts: 3, isolation: "serializable" });
    expect(result).toBe(42);
    expect(f.query.mock.calls.map(([sql]) => sql)).toEqual(["BEGIN ISOLATION LEVEL SERIALIZABLE", "ROLLBACK", "BEGIN ISOLATION LEVEL SERIALIZABLE", "COMMIT"]);
    expect(f.release).toHaveBeenCalledTimes(2);
  });
  it("bounds conflict retries and never retries after a rollback failure", async () => {
    const conflict = Object.assign(new Error("deadlock"), { code: "40P01" });
    const f = fixture();
    await expect(withTransaction(f.pool, async () => { throw conflict; }, { attempts: 2 })).rejects.toBe(conflict);
    expect(f.release).toHaveBeenCalledTimes(2);
    const broken = fixture(["ROLLBACK"]);
    await expect(withTransaction(broken.pool, async () => { throw conflict; }, { attempts: 5 })).rejects.toBe(conflict);
    expect(broken.release).toHaveBeenCalledTimes(1);
    expect(broken.release).toHaveBeenCalledWith(true);
  });
  it("does not replay an ambiguous commit even when retries are enabled", async () => {
    const f = fixture(["COMMIT"]);
    await expect(withTransaction(f.pool, async () => 1, { attempts: 5 })).rejects.toThrow("COMMIT");
    expect(f.release).toHaveBeenCalledTimes(1);
  });
});
