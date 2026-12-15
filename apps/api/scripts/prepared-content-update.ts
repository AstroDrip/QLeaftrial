import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { getPool, closePool } from "../src/lib/pg-pool.js";
import { transaction } from "../src/lib/db-query.js";
import type { QueryExecutor } from "../src/lib/pg-transaction.js";
import { contentProducts, contentProduct, requireContentProduct, contentCategory, contentMedia, requireContentMedia, standardDieffenbachia, compareUpdateProduct, compareUpdateCategory, compareUpdateMedia } from "../src/lib/content-repository.js";
import { CONTENT_FIELDS, compareRow, prepareRows } from "../src/lib/prepared-content.js";

const arg = (name: string) => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3);
const sqlite = arg("sqlite"); const postgres = process.argv.includes("--postgresql");
const apply = process.argv.includes("--apply"); const rollbackPath = arg("rollback");
if (Boolean(sqlite) || !postgres) throw new Error("Select --postgresql; SQLite targets are no longer supported");
if (postgres && apply && !process.argv.includes("--approved-production-content-write")) throw new Error("PostgreSQL writes require explicit owner approval and --approved-production-content-write");
if (rollbackPath && !apply) throw new Error("Rollback requires --apply and a reviewed backup");
if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL securely in the environment");
process.env.QLEAVES_DATABASE_PROVIDER = "postgresql";
const db = getPool();
if (process.env.NODE_ENV === "test") { const {assertFixtureTarget}=await import("./fixture-target.js"); await assertFixtureTarget(db); }
const disconnect = closePool;
try {
  if (rollbackPath) {
    const backup = JSON.parse(readFileSync(resolve(rollbackPath), "utf8"));
    if (backup.format !== "qleaves-prepared-content-backup-v1" || !Array.isArray(backup.rows)) throw new Error("Invalid content backup");
    const report = await transaction(async tx => {
      const restored: string[] = []; const conflicts: string[] = [];
      for (const row of backup.rows) {
        if (!row.id || !row.updatedAt || Object.keys(row.old ?? {}).some(key => !CONTENT_FIELDS.includes(key as any)) || Object.keys(row.next ?? {}).some(key => !CONTENT_FIELDS.includes(key as any)) || Object.keys(row.old ?? {}).length !== CONTENT_FIELDS.length || Object.keys(row.next ?? {}).length !== CONTENT_FIELDS.length) throw new Error("Invalid backup row");
        const changedFields = Object.fromEntries(CONTENT_FIELDS.filter(key => row.old[key] !== row.next[key]).map(key => [key, row.old[key]]));
        const result = await compareUpdateProduct(tx, { id: row.id, slug: row.slug, sku: row.sku, updatedAt: new Date(row.updatedAt), ...row.next }, changedFields);
        (result.count === 1 ? restored : conflicts).push(row.id);
      }
      return { mode: "rollback", restored, conflicts };
    });
    console.log(JSON.stringify(report, null, 2));
  } else {
    const master = arg("master"); const readyPath = arg("ready");
    if (!master || !readyPath) throw new Error("Provide --master=<193-product CSV> and --ready=<167-product CSV>");
    const batch = prepareRows(readFileSync(resolve(master), "utf8"), readFileSync(resolve(readyPath), "utf8"));
    const inspect = async (client: QueryExecutor) => {
      const found = await contentProducts(client, batch.ready.map(row => row.id));
      const byId = new Map<string, any>(found.map((product: any) => [product.id, product]));
      return batch.ready.map(row => ({ row, comparison: compareRow(row, byId.get(row.id) ?? null) }));
    };
    if (!apply) {
      const inspected = await inspect(db);
      console.log(JSON.stringify({ mode: "dry-run", eligible: batch.ready.length, deferred: batch.held, ready: inspected.filter(x => x.comparison.status === "ready").map(x => x.row.id), changes: inspected.filter(x => x.comparison.status === "ready").map(({ row }) => ({ id: row.id, slug: row.slug, fields: Object.fromEntries(CONTENT_FIELDS.filter(key => row.old[key] !== row.next[key]).map(key => [key, { old: row.old[key], new: row.next[key] }])) })), alreadyApplied: inspected.filter(x => x.comparison.status === "already-applied").map(x => x.row.id), conflicts: inspected.filter(x => x.comparison.status === "conflict").map(x => ({ id: x.row.id, slug: x.row.slug, reasons: x.comparison.reasons })) }, null, 2));
    } else {
      const backupPath = arg("backup");
      if (!backupPath) throw new Error("Provide --backup=<new private backup file>");
      const report = await transaction(async tx => {
        const inspected = await inspect(tx); const updated: string[] = []; const backupRows: object[] = [];
        const conflicts = inspected.filter(x => x.comparison.status === "conflict").map(x => ({ id: x.row.id, slug: x.row.slug, reasons: x.comparison.reasons }));
        for (const { row } of inspected.filter(x => x.comparison.status === "ready")) {
          const changedFields = Object.fromEntries(CONTENT_FIELDS.filter(key => row.old[key] !== row.next[key]).map(key => [key, row.next[key]]));
          const changed = await compareUpdateProduct(tx, { id: row.id, slug: row.slug, sku: row.sku, updatedAt: row.updatedAt, ...row.old }, changedFields);
          if (!changed.count) { conflicts.push({ id: row.id, slug: row.slug, reasons: ["changed during batch"] }); continue; }
          const saved = await requireContentProduct(tx, row.id);
          updated.push(row.id); backupRows.push({ id: row.id, slug: row.slug, sku: row.sku, updatedAt: saved.updatedAt, old: row.old, next: row.next });
        }
        writeFileSync(resolve(backupPath), JSON.stringify({ format: "qleaves-prepared-content-backup-v1", rows: backupRows }, null, 2), { encoding: "utf8", flag: "wx", mode: 0o600 });
        return { mode: "applied", eligible: batch.ready.length, deferred: batch.held, updated, conflicts, alreadyApplied: inspected.filter(x => x.comparison.status === "already-applied").map(x => x.row.id), backup: resolve(backupPath) };
      });
      console.log(JSON.stringify(report, null, 2));
    }
  }
} finally { await disconnect(); }
