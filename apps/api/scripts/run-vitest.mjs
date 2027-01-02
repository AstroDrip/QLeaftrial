import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const category = process.argv.find((arg) => arg === "unit" || arg === "pg");
if (category !== "unit" && category !== "pg") {
  console.error("Usage: tsx scripts/run-vitest.mjs <unit|pg>");
  process.exit(2);
}

const config = category === "unit" ? "vitest.config.ts" : "vitest.pg.config.ts";
const report = resolve(`.vitest-${category}-report.json`);
const contextFile = join(tmpdir(), "qleaves-vitest-pg-context.json");
rmSync(report, { force: true });
rmSync(contextFile, { force: true });

let cluster;
try {
  if (category === "pg") {
    const { startDisposablePostgres } = await import("./disposable-postgres.ts");
    cluster = await startDisposablePostgres("qleaves_test", 54329);
    writeFileSync(contextFile, JSON.stringify({ dataDirectory: cluster.identity.dataDirectory, url: cluster.url }));
    process.env.QLEAVES_STORAGE_MODE = "local";
    process.env.QLEAVES_DISPOSABLE_DATA_DIR = cluster.identity.dataDirectory;
    process.env.QLEAVES_DATABASE_CA = "";
    process.env.VERCEL = "";
    process.env.NODE_ENV = "test";
    process.env.ALLOW_PRODUCTION_SEED = "false";
    process.env.QLEAVES_DATABASE_PROVIDER = "postgresql";
    process.env.DATABASE_URL = cluster.url;
    process.env.DIRECT_URL = cluster.url;
    process.env.DB_POOL_MAX = "5";
    process.env.QLEAVES_ADMIN_SEED_PASSWORD = `pg-test-${randomUUID()}`;
    for (const name of [
      "EMAIL_PROVIDER_API_KEY", "ORDER_NOTIFICATION_EMAIL", "EMAIL_FROM", "CRON_SECRET", "PUBLIC_SITE_URL",
      "GOOGLE_SHEETS_ID", "GOOGLE_SERVICE_ACCOUNT_EMAIL", "GOOGLE_PRIVATE_KEY",
      "SUPABASE_URL", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_PRODUCT_IMAGE_BUCKET", "SUPABASE_BLOG_IMAGE_BUCKET",
      "FAWRAN_RECIPIENT_NAME", "FAWRAN_RECIPIENT_IDENTIFIER", "RATE_LIMIT_SALT", "ALLOWED_ORIGINS",
    ]) process.env[name] = "";
  }

  const vitestCli = resolve("../../node_modules/vitest/vitest.mjs");
  const result = spawnSync(process.execPath, [
    vitestCli,
    "run",
    "--config",
    config,
    "--reporter=json",
    `--outputFile=${report}`,
  ], { stdio: "inherit", cwd: process.cwd(), env: process.env });

  if (result.error) {
    console.error(result.error);
    process.exitCode = 1;
  } else {
    let json;
    try {
      json = JSON.parse(readFileSync(report, "utf8"));
    } catch (error) {
      console.error(`Vitest JSON report missing or invalid: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    }
    if (json) {
      const total = json.numTotalTests ?? 0;
      const failed = json.numFailedTests ?? 0;
      const pending = json.numPendingTests ?? 0;
      const suites = json.numTotalTestSuites ?? 0;
      console.log(`API ${category}: suites=${suites} tests=${total} failed=${failed} skipped=${pending} exit=${result.status ?? 1}`);
      if ((result.status ?? 1) !== 0 || total < 1 || suites < 1 || failed > 0) process.exitCode = 1;
    }
  }
} finally {
  rmSync(contextFile, { force: true });
  if (cluster) await cluster.close();
}
