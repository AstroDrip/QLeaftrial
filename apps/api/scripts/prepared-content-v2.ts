import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { getPool, closePool } from "../src/lib/pg-pool.js";
import { transaction } from "../src/lib/db-query.js";
import type { QueryExecutor } from "../src/lib/pg-transaction.js";
import { contentProducts, contentProduct, requireContentProduct, contentCategory, contentMedia, requireContentMedia, standardDieffenbachia, compareUpdateProduct, compareUpdateCategory, compareUpdateMedia } from "../src/lib/content-repository.js";
import { CONTENT_FIELDS } from "../src/lib/prepared-content.js";
import { classifyV2, prepareV2 } from "../src/lib/prepared-content-v2.js";

const arg = (name: string) => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3);
const sqlite = arg("sqlite"), postgres = process.argv.includes("--postgresql"), apply = process.argv.includes("--apply");
const master = arg("master"), ready = arg("ready"), deferred = arg("deferred"), planPath = arg("plan");
if (Boolean(sqlite) || !postgres || !master || !ready || !deferred || !planPath) throw new Error("Provide one target and --master, --ready, --deferred, --plan");
if (postgres && apply && !process.argv.includes("--approved-production-content-write")) throw new Error("Production application requires explicit approval");
const inputs = [master, ready, deferred].map(path => readFileSync(resolve(path), "utf8"));
const fingerprint = createHash("sha256").update(inputs.join("\0")).digest("hex");
const batch = prepareV2(inputs[0], inputs[1], inputs[2]);
if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL securely in the environment");
process.env.QLEAVES_DATABASE_PROVIDER = "postgresql";
const db = getPool();
if (process.env.NODE_ENV === "test") { const {assertFixtureTarget}=await import("./fixture-target.js"); await assertFixtureTarget(db); }
const disconnect = closePool;
try {
  if (!apply) {
    const found = await contentProducts(db, batch.rows.map(row => row.id));
    const byId = new Map<string, any>(found.map(row => [row.id, row]));
    const candidates: object[] = [], conflicts: object[] = [], alreadyApplied: string[] = [];
    for (const row of batch.rows) {
      const current = byId.get(row.id) ?? null, result = classifyV2(row, current);
      if (result.status === "conflict") conflicts.push({ id: row.id, slug: row.slug, reason: result.reason });
      else if (result.status === "already-applied") alreadyApplied.push(row.id);
      else candidates.push({ id: row.id, updatedAt: current.updatedAt.toISOString(), old: Object.fromEntries(CONTENT_FIELDS.map(k => [k, current[k]])) });
    }
    const plan = { format: "qleaves-content-v2-plan-v1", fingerprint, candidates, conflicts, alreadyApplied, deferred: batch.deferred };
    writeFileSync(resolve(planPath), JSON.stringify(plan, null, 2), { encoding: "utf8", flag: "wx", mode: 0o600 });
    console.log(JSON.stringify({ mode: "dry-run", eligible: 167, ready: candidates.length, conflicts, alreadyApplied, deferred: batch.deferred, plan: resolve(planPath) }, null, 2));
  } else {
    const backupPath = arg("backup"); if (!backupPath) throw new Error("Provide --backup=<new private file>");
    const plan = JSON.parse(readFileSync(resolve(planPath), "utf8"));
    if (plan.format !== "qleaves-content-v2-plan-v1" || plan.fingerprint !== fingerprint || !Array.isArray(plan.candidates) || new Set(plan.candidates.map((r: any) => r.id)).size !== plan.candidates.length) throw new Error("Invalid plan or changed CSVs");
    const byId = new Map(batch.rows.map(row => [row.id, row]));
    for (const candidate of plan.candidates) {
      const row = byId.get(candidate.id);
      if (!row || !Number.isFinite(Date.parse(candidate.updatedAt)) || !candidate.old || Object.keys(candidate.old).length !== CONTENT_FIELDS.length || !row.baselines.some(b => CONTENT_FIELDS.every(k => Object.hasOwn(candidate.old, k) && candidate.old[k] === b[k]))) throw new Error("Invalid plan candidate");
    }
    const report = await transaction(async tx => {
      const updated: string[] = [], conflicts: string[] = [], backupRows: object[] = [];
      for (const candidate of plan.candidates) {
        const row = byId.get(candidate.id)!;
        const changes = Object.fromEntries(row.allowed.filter(key => candidate.old[key] !== row.next[key]).map(key => [key, row.next[key]]));
        const result = await compareUpdateProduct(tx, { id: row.id, slug: row.slug, sku: row.sku, updatedAt: new Date(candidate.updatedAt), ...candidate.old }, changes);
        if (!result.count) { conflicts.push(row.id); continue; }
        const current = await requireContentProduct(tx, row.id);
        updated.push(row.id); backupRows.push({ id: row.id, slug: row.slug, sku: row.sku, updatedAt: current.updatedAt, old: candidate.old, next: { ...candidate.old, ...changes } });
      }
      writeFileSync(resolve(backupPath), JSON.stringify({ format: "qleaves-prepared-content-backup-v1", rows: backupRows }, null, 2), { encoding: "utf8", flag: "wx", mode: 0o600 });
      return { mode: "applied", updated, conflicts, skippedAtPlan: plan.conflicts, alreadyApplied: plan.alreadyApplied, deferred: batch.deferred, backup: resolve(backupPath) };
    });
    console.log(JSON.stringify(report, null, 2));
  }
} finally { await disconnect(); }
