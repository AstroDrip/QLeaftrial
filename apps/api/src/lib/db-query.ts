import type { QueryResultRow } from "pg";
import { getPool } from "./pg-pool.js";
import { utcTimestamp } from "./pg-values.js";
import { withTransaction, type QueryExecutor, type TransactionOptions } from "./pg-transaction.js";

export type DbValue = string | number | boolean | null | Date | readonly string[] | readonly number[];
export async function rows<T extends QueryResultRow>(sql: string, values: readonly DbValue[] = [], executor: QueryExecutor = getPool()): Promise<T[]> {
  return (await executor.query<T>(sql, values.map(value => value instanceof Date ? utcTimestamp(value) : value))).rows;
}
export async function first<T extends QueryResultRow>(sql: string, values: readonly DbValue[] = [], executor: QueryExecutor = getPool()): Promise<T | null> {
  return (await rows<T>(sql, values, executor))[0] ?? null;
}
export async function execute(sql: string, values: readonly DbValue[] = [], executor: QueryExecutor = getPool()): Promise<number> {
  return (await executor.query(sql, values.map(value => value instanceof Date ? utcTimestamp(value) : value))).rowCount ?? 0;
}
export function transaction<T>(operation: (tx: QueryExecutor) => Promise<T>, options?: TransactionOptions): Promise<T> {
  return withTransaction(getPool(), operation, options);
}
