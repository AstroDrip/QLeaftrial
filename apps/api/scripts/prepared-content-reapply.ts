import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { PrismaClient } from "../generated/sqlite/index.js";
import { CONTENT_FIELDS, compareRow, prepareRows } from "../src/lib/prepared-content.js";

const arg = (name: string) => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3);
const sqlite = arg("sqlite"), postgres = process.argv.includes("--postgresql"), apply = process.argv.includes("--apply");
const masterPath = arg("master"), readyPath = arg("ready"), previousPath = arg("previous-backup"), planPath = arg("plan");
if (Boolean(sqlite) === postgres || !masterPath || !readyPath || !previousPath || !planPath) throw new Error("Provide one target and --master, --ready, --previous-backup and --plan");
if (postgres && apply && !process.argv.includes("--approved-production-content-write")) throw new Error("PostgreSQL writes require explicit approval and --approved-production-content-write");
const masterText = readFileSync(resolve(masterPath), "utf8"), readyText = readFileSync(resolve(readyPath), "utf8"), previousText = readFileSync(resolve(previousPath), "utf8");
const fingerprint = createHash("sha256").update(masterText).update("\0").update(readyText).update("\0").update(previousText).digest("hex");
const batch = prepareRows(masterText, readyText);
const previous = JSON.parse(previousText);
if (previous.format !== "qleaves-prepared-content-backup-v1" || !Array.isArray(previous.rows) || previous.rows.length !== 167 || new Set(previous.rows.map((row: any) => row.id)).size !== 167) throw new Error("Expected the complete previous 167-product backup");
const prior = new Map<string, any>(previous.rows.map((row: any) => [row.id, row]));
for (const row of batch.ready) {
  const saved = prior.get(row.id);
  if (!saved || saved.slug !== row.slug || saved.sku !== row.sku || !Number.isFinite(Date.parse(saved.updatedAt)) || CONTENT_FIELDS.some(key => saved.old?.[key] !== row.old[key] || saved.next?.[key] !== row.next[key])) throw new Error(`Previous backup mismatch for ${row.id}`);
}
let db: PrismaClient; let disconnect: () => Promise<void>;
if (postgres) {
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL securely in the environment");
  process.env.QLEAVES_DATABASE_PROVIDER = "postgresql";
  const runtime = await import("../src/lib/prisma.js"); db = runtime.prisma; disconnect = runtime.disconnectDatabase;
} else {
  const path = resolve(sqlite!);
  if (!/\.db$/i.test(path) || !existsSync(path)) throw new Error("Expected an existing local .db file");
  db = new PrismaClient({ datasourceUrl: `file:${path.replace(/\\/g, "/")}` }); disconnect = () => db.$disconnect();
}
const selection = { id: true, slug: true, sku: true, updatedAt: true, ...Object.fromEntries(CONTENT_FIELDS.map(key => [key, true])) } as const;
try {
  if (!apply) {
    const products = await db.product.findMany({ where: { id: { in: batch.ready.map(row => row.id) } }, select: selection });
    const byId = new Map<string, Parameters<typeof compareRow>[1]>(products.map(product => [product.id, product as Parameters<typeof compareRow>[1]]));
    const candidates: Array<{ id: string; updatedAt: string }> = []; const conflicts: object[] = []; const alreadyApplied: string[] = [];
    for (const row of batch.ready) {
      const current = byId.get(row.id);
      if (!current) { conflicts.push({ id: row.id, slug: row.slug, reasons: ["missing product"] }); continue; }
      const comparison = compareRow({ ...row, updatedAt: current.updatedAt }, current);
      if (comparison.status === "already-applied") { alreadyApplied.push(row.id); continue; }
      const reasons = [...comparison.reasons];
      if (current.updatedAt.getTime() <= Date.parse(prior.get(row.id).updatedAt)) reasons.push("timestamp is not later than prior application");
      if (reasons.length) conflicts.push({ id: row.id, slug: row.slug, reasons });
      else candidates.push({ id: row.id, updatedAt: current.updatedAt.toISOString() });
    }
    const plan = { format: "qleaves-content-reapply-plan-v1", fingerprint, createdAt: new Date().toISOString(), candidates, conflicts, alreadyApplied, deferred: batch.held };
    writeFileSync(resolve(planPath), JSON.stringify(plan, null, 2), { encoding: "utf8", flag: "wx", mode: 0o600 });
    console.log(JSON.stringify({ mode: "dry-run", plan: resolve(planPath), ready: candidates.length, conflicts, alreadyApplied, deferred: batch.held.length, note: "Current timestamps are the new review baseline; prior changes to other fields cannot be reconstructed." }, null, 2));
  } else {
    const backupPath = arg("backup"); if (!backupPath) throw new Error("Apply requires --backup=<new private file>");
    const plan = JSON.parse(readFileSync(resolve(planPath), "utf8"));
    if (plan.format !== "qleaves-content-reapply-plan-v1" || plan.fingerprint !== fingerprint || !Array.isArray(plan.candidates) || new Set(plan.candidates.map((c: any) => c.id)).size !== plan.candidates.length) throw new Error("Invalid plan or input files changed; create and review a fresh plan");
    const byId = new Map(batch.ready.map(row => [row.id, row]));
    for (const candidate of plan.candidates) if (!byId.has(candidate.id) || !Number.isFinite(Date.parse(candidate.updatedAt)) || Date.parse(candidate.updatedAt) <= Date.parse(prior.get(candidate.id).updatedAt)) throw new Error("Invalid plan candidate");
    const report = await db.$transaction(async tx => {
      const updated: string[] = [], conflicts: string[] = []; const backupRows: object[] = [];
      for (const candidate of plan.candidates) {
        const row = byId.get(candidate.id)!;
        const changedFields = Object.fromEntries(CONTENT_FIELDS.filter(key => row.old[key] !== row.next[key]).map(key => [key, row.next[key]]));
        const changed = await tx.product.updateMany({ where: { id: row.id, slug: row.slug, sku: row.sku, updatedAt: new Date(candidate.updatedAt), ...row.old }, data: changedFields });
        if (!changed.count) { conflicts.push(row.id); continue; }
        const saved = await tx.product.findUniqueOrThrow({ where: { id: row.id }, select: { updatedAt: true } });
        updated.push(row.id); backupRows.push({ id: row.id, slug: row.slug, sku: row.sku, updatedAt: saved.updatedAt, old: row.old, next: row.next });
      }
      writeFileSync(resolve(backupPath), JSON.stringify({ format: "qleaves-prepared-content-backup-v1", rows: backupRows }, null, 2), { encoding: "utf8", flag: "wx", mode: 0o600 });
      return { mode: "applied", updated, conflicts, excludedByPlan: plan.conflicts, alreadyApplied: plan.alreadyApplied, deferred: batch.held, backup: resolve(backupPath) };
    }, { timeout: 60000 });
    console.log(JSON.stringify(report, null, 2));
  }
} finally { await disconnect(); }
