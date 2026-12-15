import type { Pool, PoolClient } from "pg";
import { isTransactionConflict } from "./pg-errors.js";

export type QueryExecutor = Pick<PoolClient, "query">;
export type TransactionOptions = { isolation?: "read committed" | "repeatable read" | "serializable"; attempts?: number };
const uncertainCommits = new WeakSet<object>();
/** A failed COMMIT may already have succeeded. Keep storage files and do not replay writes. */
export function isCommitUncertain(error: unknown): boolean {
  return (typeof error === "object" && error !== null) && uncertainCommits.has(error);
}
const statements = {
  "read committed": "BEGIN",
  "repeatable read": "BEGIN ISOLATION LEVEL REPEATABLE READ",
  serializable: "BEGIN ISOLATION LEVEL SERIALIZABLE",
} as const;

/** Only replay database-only callbacks after a confirmed rollback. No nested BEGIN or external side effects. */
export async function withTransaction<T>(pool: Pool, operation: (client: PoolClient) => Promise<T>, options: TransactionOptions = {}): Promise<T> {
  const attempts = options.attempts ?? 1;
  const begin = statements[options.isolation ?? "read committed"];
  if (!begin || !Number.isInteger(attempts) || attempts < 1 || attempts > 5) throw new Error("Invalid PostgreSQL transaction options");
  for (let attempt = 1; ; attempt++) {
    const client = await pool.connect();
    let started = false;
    let committing = false;
    let discard = false;
    let retry = false;
    try {
      await client.query(begin);
      started = true;
      const result = await operation(client);
      committing = true;
      await client.query("COMMIT");
      return result;
    } catch (error) {
      if (committing && typeof error === "object" && error !== null) uncertainCommits.add(error);
      if (!started || committing) discard = true;
      else {
        try {
          await client.query("ROLLBACK");
          retry = attempt < attempts && isTransactionConflict(error);
        } catch { discard = true; }
      }
      // Even a retryable-looking COMMIT error is conservatively not replayed here.
      if (!retry) throw error;
    } finally { client.release(discard); }
    await new Promise<void>(resolve => setTimeout(resolve, 5 * attempt + Math.floor(Math.random() * 15)));
  }
}
