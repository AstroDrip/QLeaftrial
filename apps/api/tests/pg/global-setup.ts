import { startDisposablePostgres } from '../../scripts/disposable-postgres.js';
import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
export const PG_TEST_PORT=54329;
export const PG_TEST_DATABASE='qleaves_test';
// Test workers import this after their setup has installed the injected URL.
export const PG_TEST_URL=process.env.DATABASE_URL ?? '';
export const PG_TEST_CONTEXT_FILE = join(tmpdir(), "qleaves-vitest-pg-context.json");
export default async function setup() {
  const cluster=await startDisposablePostgres(PG_TEST_DATABASE,PG_TEST_PORT);
  writeFileSync(PG_TEST_CONTEXT_FILE, JSON.stringify({ dataDirectory: cluster.identity.dataDirectory, url: cluster.url }));
  return ()=>{ rmSync(PG_TEST_CONTEXT_FILE,{force:true}); return cluster.close(); };
}
