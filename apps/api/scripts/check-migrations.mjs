// Read-only release gate. Never applies SQL or prints connection credentials.
import { fileURLToPath } from "node:url";
import pg from "pg";
import { databaseConnection } from "../src/lib/database-connection.ts";
import { expectedMigrations, migrationProblems, accessProblems } from "./release-checks.mjs";

if (process.env.QLEAVES_DATABASE_PROVIDER !== "postgresql") {
  console.log("Migration check skipped (not a PostgreSQL build).");
  process.exit(0);
}
const url = process.env.DIRECT_URL?.trim() || process.env.DATABASE_URL?.trim();
if (!url) { console.error("Migration check: DATABASE_URL is not set."); process.exit(1); }
let client;
try {
  const directory = fileURLToPath(new URL("../database/postgresql/migrations/", import.meta.url));
  const expected = expectedMigrations(directory);
  const target = new URL(url);
  const supabase = /(?:\.pooler\.supabase\.com|^db\.[a-z0-9]+\.supabase\.co)$/.test(target.hostname);
  client = new pg.Client({ ...databaseConnection(url), connectionTimeoutMillis: 15_000, statement_timeout: 30_000 });
  await client.connect();
  await client.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const history = (await client.query('SELECT migration_name, checksum, finished_at, rolled_back_at FROM public."qleaves_schema_migrations"')).rows;
  const problems = migrationProblems(expected, history);
  if (supabase && !problems.length) {
    const tables = (await client.query("SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p')")).rows.map(row => row.relname);
    const rows = (await client.query(`SELECT c.relname AS table_name, r.rolname AS role_name, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced,
      has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS table_access,
      has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') AS column_access
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN pg_roles r
      WHERE n.nspname='public' AND c.relkind IN ('r','p') AND r.rolname IN ('anon','authenticated')`)).rows;
    problems.push(...accessProblems(tables, rows));
  }
  await client.query("COMMIT");
  if (problems.length) {
    console.error("Migration/security check FAILED:\n" + problems.map(problem => `  - ${problem}`).join("\n"));
    console.error("Review PROJECT_RECORD.md; apply only reviewed pending migrations and verify access before building.");
    process.exitCode = 1;
  } else console.log(`Migration check: all ${expected.size} migrations are applied; checksums verified${supabase ? "; application grants/RLS verified" : ""}.`);
} catch (error) {
  console.error(`Migration check could not verify the database (${error?.code ?? error?.name ?? "error"}). Check target and trusted CA; the build cannot proceed.`);
  process.exitCode = 1;
} finally { if (client) await client.end().catch(() => undefined); }
