// Starts a real, throwaway PostgreSQL for the PostgreSQL test run (npm run test:pg -w @qleaves/api), applies the
// repository's production migrations to it exactly as production gets them (prisma migrate deploy), and removes it
// afterwards. Nothing here can reach the production database: the server listens on localhost only, on its own port,
// with its own data folder in the system temp directory.
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";

export const PG_TEST_PORT = 54329;
export const PG_TEST_DATABASE = "qleaves_test";
export const PG_TEST_URL = `postgresql://postgres:postgres@127.0.0.1:${PG_TEST_PORT}/${PG_TEST_DATABASE}`;

const apiRoot = fileURLToPath(new URL("../..", import.meta.url));

export default async function setup() {
  const directory = mkdtempSync(join(tmpdir(), "qleaves-pg-test-"));
  const databaseDir = join(directory, "data");
  const server = new EmbeddedPostgres({
    databaseDir,
    user: "postgres",
    password: "postgres",
    port: PG_TEST_PORT,
    persistent: false,
    // Same text encoding as Supabase (UTF-8), not the Windows code page: Arabic names must be stored as they are.
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: () => undefined,
  });
  let started = false;
  const cleanup = async () => {
    if (started) await server.stop();
    rmSync(directory, { recursive: true, force: true });
  };
  try {
    await server.initialise();
    await server.start();
    started = true;
    // Check that the fixed port really belongs to the cluster we just initialized, before creating databases or
    // applying migrations. A different local PostgreSQL instance must not be treated as disposable.
    const client = new pg.Client({ connectionString: PG_TEST_URL.replace(/\/[^/]+$/, "/postgres"), ssl: false, connectionTimeoutMillis: 5000 });
    try {
      await client.connect();
      const { rows } = await client.query<{ data_dir: string }>("select current_setting('data_directory') as data_dir");
      if (rows.length !== 1 || relative(realpathSync(databaseDir), realpathSync(rows[0].data_dir)) !== "") {
        throw new Error("PostgreSQL test server is not the newly created temporary cluster; refusing to migrate");
      }
      // Create the database on the same verified connection, not through an inherited database URL.
      await client.query(`create database "${PG_TEST_DATABASE}"`);
    } finally {
      await client.end();
    }
    execFileSync(process.execPath, ["scripts/prisma.mjs", "migrate", "deploy", "--schema", "prisma/postgresql/schema.prisma"], {
      cwd: apiRoot,
      env: { ...process.env, NODE_ENV: "test", QLEAVES_DATABASE_PROVIDER: "postgresql", DATABASE_URL: PG_TEST_URL, DIRECT_URL: PG_TEST_URL },
      stdio: "pipe",
    });
    return cleanup;
  } catch (error) {
    await cleanup();
    throw error;
  }
}
