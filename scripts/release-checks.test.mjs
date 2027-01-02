import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { expectedMigrations, migrationProblems, accessProblems } from "../apps/api/scripts/release-checks.mjs";
import { databaseConnection } from "../apps/api/src/lib/database-connection.ts";

const url = "postgresql://postgres.test:fake@aws-0-ap-south-1.pooler.supabase.com:5432/postgres";
test("remote database options always verify TLS and preserve pooler options", () => {
  const config = databaseConnection(`${url}?pgbouncer=true&sslmode=require&sslaccept=strict`, "");
  assert.equal(config.ssl.rejectUnauthorized, true);
  assert.equal(new URL(config.connectionString).searchParams.get("pgbouncer"), "true");
  assert.equal(new URL(config.connectionString).searchParams.has("sslmode"), false);
  for (const options of ["sslmode=disable", "sslmode=no-verify", "sslaccept=accept_invalid_certs", "sslrootcert=some-file", "ssl=false", "uselibpqcompat=true", "SSLMode=disable", "host=other.example", "options=-csearch_path=other"]) assert.throws(() => databaseConnection(`${url}?${options}`, ""));
  assert.throws(() => databaseConnection(url, "C:/path/to/cert.crt"));
  assert.deepEqual(databaseConnection("postgresql://postgres:test@127.0.0.1:5432/test"), { connectionString: "postgresql://postgres:test@127.0.0.1:5432/test" });
});
test("release gate verifies complete migration history and checksums", () => {
  const expected = expectedMigrations(fileURLToPath(new URL("../apps/api/database/postgresql/migrations/", import.meta.url)));
  assert.equal(expected.size, 31);
  const history = [...expected].map(([migration_name, checksums]) => ({ migration_name, checksum: [...checksums][0], finished_at: "finished", rolled_back_at: null }));
  assert.deepEqual(migrationProblems(expected, history), []);
  assert.match(migrationProblems(expected, history.slice(0, -1)).join(), /9u_manual_customer_story_consent/);
  assert.match(migrationProblems(expected, history.filter(row => row.migration_name !== "9j_archive_delivered_orders")).join(), /9j_archive_delivered_orders/);
  assert.match(migrationProblems(expected, [...history, history[0]]).join(), /duplicate/);
  assert.match(migrationProblems(expected, [{ ...history[0], checksum: "wrong" }, ...history.slice(1)]).join(), /checksum/);
  assert.match(migrationProblems(expected, [...history, { ...history[0], migration_name: "unexpected" }]).join(), /Unexpected/);
  assert.deepEqual(migrationProblems(expected, [{ ...history[0], rolled_back_at: "rolled back" }, ...history]), []);
});
test("release access check fails for missing, forced, and effectively granted roles", () => {
  const rows = ["anon", "authenticated"].map(role_name => ({ table_name: "Product", role_name, rls: true, forced: false, table_access: false, column_access: false }));
  assert.deepEqual(accessProblems(["Product"], rows), []);
  assert.equal(accessProblems(["Product"], rows.slice(0, 1)).length, 1);
  for (const property of ["forced", "table_access", "column_access"]) assert.equal(accessProblems(["Product"], [{ ...rows[0], [property]: true }, rows[1]]).length, 1);
  assert.equal(accessProblems(["Product"], [{ ...rows[0], rls: false }, rows[1]]).length, 1);
});

test("Vercel verifies runtime, direct and Storage project identity", async () => {
  const { spawnSync } = await import("node:child_process");
  const ref = "abcdefghijklmnopqrst";
  const session = `postgresql://postgres.${ref}:fake@aws-0-ap-south-1.pooler.supabase.com:5432/postgres`;
  const env = { QLEAVES_DATABASE_PROVIDER: "postgresql", DATABASE_URL: session.replace(":5432", ":6543") + "?pgbouncer=true", DIRECT_URL: session, SUPABASE_URL: `https://${ref}.supabase.co`, SUPABASE_PRODUCT_IMAGE_BUCKET: "product-images", SUPABASE_SECRET_KEY: "sb_secret_test", RATE_LIMIT_SALT: "abcdefghijk0123456789ABCDEFGHIJK" };
  const run = overrides => spawnSync(process.execPath, [fileURLToPath(new URL("./verify-vercel-env.mjs", import.meta.url))], { env: { ...env, ...overrides }, encoding: "utf8" });
  assert.equal(run({}).status, 0);
  const wrong = run({ DIRECT_URL: session.replace(ref, "zyxwvutsrqponmlkjihg") });
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /DIRECT_URL/);
  assert.equal(run({ DIRECT_URL: "" }).status, 1);
  assert.equal(run({ SUPABASE_URL: "https://another.supabase.co" }).status, 1);
  assert.equal(run({ DIRECT_URL: session.replace(":5432", ":6543") }).status, 1);
  assert.equal(run({ VITE_CRON_SECRET: "do-not-print-this" }).status, 1);
  assert.doesNotMatch(run({ VITE_CRON_SECRET: "do-not-print-this" }).stderr, /do-not-print-this/);
});
