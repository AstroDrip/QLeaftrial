import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { QueryResultRow } from "pg";
import { getPool, closePool } from "../src/lib/pg-pool.js";
import { transaction } from "../src/lib/db-query.js";
import { parseEnrichmentCsv } from "../src/lib/product-enrichment.js";
import type { QueryExecutor } from "../src/lib/pg-transaction.js";

const EXPECTED_ROWS = 145;
const VALID_CARE_LEVELS = new Set(["easy", "moderate", "demanding"]);
const CONFIRM_FLAG = "--confirm-production-plant-content";
const DEFAULT_CSV = "C:\\Users\\HP\\Downloads\\qleaves_published_plant_catalogue_general_entries_audited.csv";

// The only Product columns this script is permitted to update.
const FIELDS = [
  "description", "scientificName", "light", "careLevel", "watering", "humidity", "soil", "temperature", "handlingNote",
  "descriptionAr", "lightAr", "wateringAr", "humidityAr", "soilAr", "temperatureAr", "handlingNoteAr",
] as const;
type Field = (typeof FIELDS)[number];
type CsvRow = Record<string, string> & { id: string; sku: string; slug: string; name: string; published: string };
type DbProduct = QueryResultRow & {
  id: string; sku: string; slug: string; name: string; published: boolean; updatedAt: Date | string;
};

const value = (v: unknown) => (v == null ? "" : String(v).trim());
const missing = (v: unknown) => value(v) === "";

async function run(tx: QueryExecutor, rows: CsvRow[], apply: boolean) {
  if (apply) {
    await tx.query("SET LOCAL lock_timeout = '5s'");
    await tx.query("SET LOCAL statement_timeout = '30s'");
  } else {
    await tx.query("SET TRANSACTION READ ONLY");
  }

  const ids = rows.map((r) => value(r.id));
  const columns = FIELDS.map((f) => `"${f}"`).join(", ");
  const selected = await tx.query<DbProduct>(
    `SELECT "id", "sku", "slug", "name", "published", "updatedAt", ${columns}
       FROM public."Product"
      WHERE "id" = ANY($1::text[])
      ORDER BY "id"${apply ? " FOR UPDATE" : ""}`,
    [ids],
  );

  const byId = new Map(selected.rows.map((p) => [p.id, p]));
  const issues: string[] = [];
  const plans: { csv: CsvRow; db: DbProduct; patch: Partial<Record<Field, string>> }[] = [];

  if (selected.rows.length !== rows.length) {
    issues.push(`Database returned ${selected.rows.length} products for ${rows.length} CSV records.`);
  }

  for (const csv of rows) {
    const id = value(csv.id);
    const db = byId.get(id);
    if (!db) { issues.push(`Product not found: ${value(csv.name)} (${id}).`); continue; }
    if (db.sku !== value(csv.sku)) issues.push(`SKU mismatch: ${value(csv.name)} (${id}).`);
    if (db.slug !== value(csv.slug)) issues.push(`Slug mismatch: ${value(csv.name)} (${id}).`);
    if (db.name !== value(csv.name)) issues.push(`Name mismatch: ${id}; CSV=${value(csv.name)}, database=${db.name}.`);
    if (db.published !== true) issues.push(`Product is not currently published: ${value(csv.name)} (${id}).`);

    const patch: Partial<Record<Field, string>> = {};
    for (const field of FIELDS) {
      const incoming = value(csv[field]);
      if (incoming && missing(db[field])) patch[field] = incoming;
    }
    plans.push({ csv, db, patch });
  }

  if (issues.length) throw new Error(`Preflight failed; no changes committed:\n${issues.join("\n")}`);

  const fieldCounts: Record<Field, number> = Object.fromEntries(FIELDS.map((f) => [f, 0])) as Record<Field, number>;
  let existingValuesPreserved = 0;
  for (const plan of plans) {
    for (const field of FIELDS) {
      if (!value(plan.csv[field])) continue;
      if (missing(plan.db[field])) {
        if (plan.patch[field]) fieldCounts[field] += 1;
      } else {
        existingValuesPreserved += 1;
      }
    }
  }

  const changed = plans.filter((p) => Object.keys(p.patch).length > 0);
  const totalFieldUpdates = Object.values(fieldCounts).reduce((a, b) => a + b, 0);
  const report: Record<string, unknown> = {
    csvRecords: rows.length,
    databaseMatches: selected.rows.length,
    productsToUpdate: changed.length,
    totalFieldUpdates,
    fieldUpdateCounts: fieldCounts,
    existingValuesPreserved,
  };

  if (!apply) return { mode: "dry-run-no-writes", ...report };

  // Save the original values for all matched products before the first update.
  const backupDir = fileURLToPath(new URL("../backups", import.meta.url));
  mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = resolve(backupDir, `published-plant-content-backup-${stamp}.json`);
  writeFileSync(backupPath, JSON.stringify({
    createdAt: new Date().toISOString(),
    products: selected.rows.map((p) => ({
      id: p.id, sku: p.sku, slug: p.slug, name: p.name, published: p.published, updatedAt: p.updatedAt,
      content: Object.fromEntries(FIELDS.map((f) => [f, p[f] ?? null])),
    })),
  }, null, 2) + "\n", "utf8");

  for (const plan of changed) {
    const entries = Object.entries(plan.patch) as [Field, string][];
    const params: unknown[] = entries.map(([, v]) => v);
    const start = params.length;
    params.push(value(plan.csv.id), value(plan.csv.sku), value(plan.csv.slug), value(plan.csv.name));
    const set = entries.map(([field], i) => `"${field}" = $${i + 1}`);
    const identity = [
      `"id" = $${start + 1}`, `"sku" = $${start + 2}`, `"slug" = $${start + 3}`,
      `"name" = $${start + 4}`, '"published" IS TRUE',
    ];
    const stillBlank = entries.map(([field]) =>
      `NULLIF(regexp_replace(COALESCE("${field}", ''), '[[:space:]]', '', 'g'), '') IS NULL`,
    );
    const result = await tx.query(
      `UPDATE public."Product" SET ${[...set, '"updatedAt" = NOW()'].join(", ")}
       WHERE ${[...identity, ...stillBlank].join(" AND ")}`,
      params,
    );
    if (result.rowCount !== 1) throw new Error(`Safe update check failed for ${value(plan.csv.name)} (${value(plan.csv.id)}).`);
  }

  // Verify every field inserted by this transaction before allowing COMMIT.
  const changedIds = changed.map((p) => value(p.csv.id));
  if (changedIds.length) {
    const verify = await tx.query<DbProduct>(
      `SELECT "id", ${columns} FROM public."Product" WHERE "id" = ANY($1::text[])`,
      [changedIds],
    );
    const after = new Map(verify.rows.map((p) => [p.id, p]));
    for (const plan of changed) {
      const product = after.get(value(plan.csv.id));
      if (!product) throw new Error(`Verification could not find ${value(plan.csv.name)}.`);
      for (const [field, expected] of Object.entries(plan.patch) as [Field, string][]) {
        if (product[field] !== expected) throw new Error(`Verification failed for ${value(plan.csv.name)} / ${field}.`);
      }
    }
  }

  const afterAll = await tx.query<DbProduct>(
    `SELECT "id", ${columns} FROM public."Product" WHERE "id" = ANY($1::text[])`, [ids],
  );
  const remainingBlankFields = Object.fromEntries(
    FIELDS.map((field) => [field, afterAll.rows.filter((p) => missing(p[field])).length]),
  );

  return { mode: "applied-and-verified", ...report, remainingBlankFieldsAfterUpdate: remainingBlankFields, backupPath };
}

async function main() {
  // Load the existing API environment file; no credentials are printed or requested in chat.
  try { process.loadEnvFile(".env"); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }

  if (process.env.QLEAVES_DATABASE_PROVIDER !== "postgresql" || !process.env.DATABASE_URL?.trim()) {
    throw new Error('apps/api/.env must contain QLEAVES_DATABASE_PROVIDER="postgresql" and DATABASE_URL.');
  }

  const apply = process.argv.includes("--apply");
  if (apply && !process.argv.includes(CONFIRM_FLAG)) {
    throw new Error(`For production writes, include both --apply and ${CONFIRM_FLAG}.`);
  }

  const csvPath = resolve(process.argv.find((a) => a.startsWith("--csv="))?.slice(6) || DEFAULT_CSV);
  const rows = parseEnrichmentCsv(readFileSync(csvPath, "utf8")) as unknown as CsvRow[];
  const problems: string[] = [];
  if (rows.length !== EXPECTED_ROWS) problems.push(`Expected ${EXPECTED_ROWS} CSV records; found ${rows.length}.`);
  for (const key of ["id", "sku", "slug"] as const) {
    if (new Set(rows.map((r) => value(r[key])).filter(Boolean)).size !== rows.length) problems.push(`CSV ${key} values are empty or duplicated.`);
  }
  for (const [i, row] of rows.entries()) {
    if (!value(row.id) || !value(row.sku) || !value(row.slug) || !value(row.name)) problems.push(`CSV row ${i + 2} has incomplete product identity.`);
    if (value(row.published).toLowerCase() !== "true") problems.push(`CSV row ${i + 2} is not marked published.`);
    const careLevel = value(row.careLevel);
    if (careLevel && !VALID_CARE_LEVELS.has(careLevel)) {
      problems.push(`CSV row ${i + 2} (${value(row.name)}) has unsupported careLevel "${careLevel}"; use easy, moderate, or demanding.`);
    }
  }
  if (problems.length) throw new Error(problems.join("\n"));

  const report = await transaction((tx) => run(tx, rows, apply));
  console.log(JSON.stringify({ csvPath, ...report }, null, 2));
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Import failed; inspect the database before retrying.");
  process.exitCode = 1;
} finally {
  await closePool();
}
