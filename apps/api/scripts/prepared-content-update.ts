import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { PrismaClient } from "../generated/sqlite/index.js";
import { CONTENT_FIELDS, compareRow, prepareRows } from "../src/lib/prepared-content.js";

const arg = (name: string) => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3);
const sqlite = arg("sqlite"); const postgres = process.argv.includes("--postgresql");
const apply = process.argv.includes("--apply"); const rollbackPath = arg("rollback");
if (Boolean(sqlite) === postgres) throw new Error("Select exactly one target: --sqlite=<existing .db> or --postgresql");
if (postgres && apply && !process.argv.includes("--approved-production-content-write")) throw new Error("PostgreSQL writes require explicit owner approval and --approved-production-content-write");
if (rollbackPath && !apply) throw new Error("Rollback requires --apply and a reviewed backup");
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
  if (rollbackPath) {
    const backup = JSON.parse(readFileSync(resolve(rollbackPath), "utf8"));
    if (backup.format !== "qleaves-prepared-content-backup-v1" || !Array.isArray(backup.rows)) throw new Error("Invalid content backup");
    const report = await db.$transaction(async tx => {
      const restored: string[] = []; const conflicts: string[] = [];
      for (const row of backup.rows) {
        if (!row.id || !row.updatedAt || Object.keys(row.old ?? {}).some(key => !CONTENT_FIELDS.includes(key as any)) || Object.keys(row.next ?? {}).some(key => !CONTENT_FIELDS.includes(key as any)) || Object.keys(row.old ?? {}).length !== CONTENT_FIELDS.length || Object.keys(row.next ?? {}).length !== CONTENT_FIELDS.length) throw new Error("Invalid backup row");
        const changedFields = Object.fromEntries(CONTENT_FIELDS.filter(key => row.old[key] !== row.next[key]).map(key => [key, row.old[key]]));
        const result = await tx.product.updateMany({ where: { id: row.id, slug: row.slug, sku: row.sku, updatedAt: new Date(row.updatedAt), ...row.next }, data: changedFields });
        (result.count === 1 ? restored : conflicts).push(row.id);
      }
      return { mode: "rollback", restored, conflicts };
    }, { timeout: 60000 });
    console.log(JSON.stringify(report, null, 2));
  } else {
    const master = arg("master"); const readyPath = arg("ready");
    if (!master || !readyPath) throw new Error("Provide --master=<193-product CSV> and --ready=<167-product CSV>");
    const batch = prepareRows(readFileSync(resolve(master), "utf8"), readFileSync(resolve(readyPath), "utf8"));
    const inspect = async (client: any) => {
      const found = await client.product.findMany({ where: { id: { in: batch.ready.map(row => row.id) } }, select: selection });
      const byId = new Map<string, any>(found.map((product: any) => [product.id, product]));
      return batch.ready.map(row => ({ row, comparison: compareRow(row, byId.get(row.id) ?? null) }));
    };
    if (!apply) {
      const inspected = await inspect(db);
      console.log(JSON.stringify({ mode: "dry-run", eligible: batch.ready.length, deferred: batch.held, ready: inspected.filter(x => x.comparison.status === "ready").map(x => x.row.id), changes: inspected.filter(x => x.comparison.status === "ready").map(({ row }) => ({ id: row.id, slug: row.slug, fields: Object.fromEntries(CONTENT_FIELDS.filter(key => row.old[key] !== row.next[key]).map(key => [key, { old: row.old[key], new: row.next[key] }])) })), alreadyApplied: inspected.filter(x => x.comparison.status === "already-applied").map(x => x.row.id), conflicts: inspected.filter(x => x.comparison.status === "conflict").map(x => ({ id: x.row.id, slug: x.row.slug, reasons: x.comparison.reasons })) }, null, 2));
    } else {
      const backupPath = arg("backup");
      if (!backupPath) throw new Error("Provide --backup=<new private backup file>");
      const report = await db.$transaction(async tx => {
        const inspected = await inspect(tx); const updated: string[] = []; const backupRows: object[] = [];
        const conflicts = inspected.filter(x => x.comparison.status === "conflict").map(x => ({ id: x.row.id, slug: x.row.slug, reasons: x.comparison.reasons }));
        for (const { row } of inspected.filter(x => x.comparison.status === "ready")) {
          const changedFields = Object.fromEntries(CONTENT_FIELDS.filter(key => row.old[key] !== row.next[key]).map(key => [key, row.next[key]]));
          const changed = await tx.product.updateMany({ where: { id: row.id, slug: row.slug, sku: row.sku, updatedAt: row.updatedAt, ...row.old }, data: changedFields });
          if (!changed.count) { conflicts.push({ id: row.id, slug: row.slug, reasons: ["changed during batch"] }); continue; }
          const saved = await tx.product.findUniqueOrThrow({ where: { id: row.id }, select: { updatedAt: true } });
          updated.push(row.id); backupRows.push({ id: row.id, slug: row.slug, sku: row.sku, updatedAt: saved.updatedAt, old: row.old, next: row.next });
        }
        writeFileSync(resolve(backupPath), JSON.stringify({ format: "qleaves-prepared-content-backup-v1", rows: backupRows }, null, 2), { encoding: "utf8", flag: "wx", mode: 0o600 });
        return { mode: "applied", eligible: batch.ready.length, deferred: batch.held, updated, conflicts, alreadyApplied: inspected.filter(x => x.comparison.status === "already-applied").map(x => x.row.id), backup: resolve(backupPath) };
      }, { timeout: 60000 });
      console.log(JSON.stringify(report, null, 2));
    }
  }
} finally { await disconnect(); }
