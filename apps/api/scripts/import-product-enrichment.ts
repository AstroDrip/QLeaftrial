import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyProductEnrichment,
  buildEnrichmentBackup,
  inspectProductEnrichment,
  parseEnrichmentCsv,
  type ExistingProductContent,
} from "../src/lib/product-enrichment.js";

const DEFAULT_CSV_PATH = "C:\\Users\\HP\\Downloads\\QLeaves_English_Content_Patch_Review.csv";
const CONFIRM_PRODUCTION_FLAG = "--confirm-production-enrichment";

const apply = process.argv.includes("--apply");
const confirmedProduction = process.argv.includes(CONFIRM_PRODUCTION_FLAG);
const csvArg = process.argv.find((arg) => arg.startsWith("--csv="))?.slice(6);
const csvPath = resolve(csvArg || DEFAULT_CSV_PATH);

if (process.env.QLEAVES_DATABASE_PROVIDER !== "postgresql") {
  console.error("Refusing to run: QLEAVES_DATABASE_PROVIDER must be explicitly set to \"postgresql\".");
  process.exit(1);
}

if (!process.env.DATABASE_URL?.trim()) {
  console.error("Refusing to run: DATABASE_URL must be set in the environment.");
  process.exit(1);
}

if (apply && !confirmedProduction) {
  console.error(`Refusing to apply: PostgreSQL writes require both --apply and ${CONFIRM_PRODUCTION_FLAG}.`);
  process.exit(1);
}

const rows = parseEnrichmentCsv(readFileSync(csvPath, "utf8"));
const { getPool, closePool: disconnectDatabase } = await import("../src/lib/pg-pool.js");
const { transaction } = await import("../src/lib/db-query.js");
const { contentProducts } = await import("../src/lib/content-repository.js");
const db = getPool();
if (process.env.NODE_ENV === "test") { const {assertFixtureTarget}=await import("./fixture-target.js"); await assertFixtureTarget(db); }

try {
  if (!apply) {
    const report = await inspectProductEnrichment(db, rows);
    console.log(JSON.stringify(report, null, 2));
    if (report.issues.length > 0) {
      process.exitCode = 1;
    }
  } else {
    const preflight = await inspectProductEnrichment(db, rows);
    if (preflight.issues.length > 0) {
      console.error(JSON.stringify({ ...preflight, mode: "apply-aborted" }, null, 2));
      process.exitCode = 1;
    } else {
      const currentProducts = await contentProducts(db);

      const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
      const backupDir = fileURLToPath(new URL("../backups", import.meta.url));
      mkdirSync(backupDir, { recursive: true });
      const backupPath = resolve(backupDir, `product-enrichment-backup-${timestamp}.json`);
      writeFileSync(backupPath, `${JSON.stringify(buildEnrichmentBackup(currentProducts), null, 2)}\n`, "utf8");

      const result = await transaction(
        (tx) => applyProductEnrichment(tx, rows),
      );

      console.log(JSON.stringify({ mode: "applied", backupPath, ...result }, null, 2));
    }
  }
} catch (error) {
  console.error(
    error instanceof Error && error.constructor.name === "Error"
      ? error.message
      : "Database operation failed; no product enrichment changes were committed.",
  );
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
