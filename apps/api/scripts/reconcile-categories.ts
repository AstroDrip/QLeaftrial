import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getPool, closePool } from "../src/lib/pg-pool.js";
import { transaction } from "../src/lib/db-query.js";
import type { QueryExecutor } from "../src/lib/pg-transaction.js";
import { contentProducts, contentProduct, requireContentProduct, contentCategory, contentMedia, requireContentMedia, standardDieffenbachia, compareUpdateProduct, compareUpdateCategory, compareUpdateMedia } from "../src/lib/content-repository.js";
import { applyCategoryPlan, inspectCategoryPlan, parsePlacementCsv } from "../src/lib/category-reconciliation.js";

// Dry-run by default. A PostgreSQL write requires two explicit operator flags after approval.
const target = process.argv.find(value => value.startsWith("--sqlite="))?.slice(9);
const postgresql = process.argv.includes("--postgresql");
if (Boolean(target) || !postgresql) throw new Error("Choose --postgresql. Default is dry-run; SQLite targets are no longer supported.");
if (postgresql && process.argv.includes("--apply") && !process.argv.includes("--approved-production-category-write")) throw new Error("Production category writes require explicit owner approval and --approved-production-category-write");
if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL securely in the environment");
process.env.QLEAVES_DATABASE_PROVIDER = "postgresql";
const db = getPool();
if (process.env.NODE_ENV === "test") { const {assertFixtureTarget}=await import("./fixture-target.js"); await assertFixtureTarget(db); }
const disconnect = closePool;
const rows = parsePlacementCsv(readFileSync(fileURLToPath(new URL("../prisma/category-placement-plan.csv", import.meta.url)), "utf8"));
try {
  if (process.argv.includes("--apply")) console.log(JSON.stringify(await transaction(tx => applyCategoryPlan(tx, rows))));
  else {
    const result = await inspectCategoryPlan(db, rows);
    console.log(JSON.stringify({ mode: "dry-run", products: result.products.length, media: result.media.length, issues: result.issues }, null, 2));
    if (result.issues.length) process.exitCode = 1;
  }
} catch (error) {
  console.error(error instanceof Error && error.constructor.name === "Error" ? error.message : "Database operation failed; no category plan was committed.");
  process.exitCode = 1;
} finally { await disconnect(); }
