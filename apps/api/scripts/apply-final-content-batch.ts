import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { PrismaClient } from "../generated/sqlite/index.js";
import { CONTENT_FIELDS } from "../src/lib/prepared-content.js";

const arg = (key: string) => process.argv.find(v => v.startsWith(`--${key}=`))?.slice(key.length + 3);
const sqlite = arg("sqlite"), postgres = process.argv.includes("--postgresql"), planPath = arg("plan"), backupPath = arg("backup"), rollbackPath = arg("rollback");
const apply = process.argv.includes("--apply");
if (Boolean(sqlite) === postgres || !planPath || (apply && !rollbackPath && !backupPath) || (rollbackPath && !apply)) throw new Error("Provide one database target, --plan, and --backup when applying or --rollback when restoring");
if (postgres && apply && !process.argv.includes("--approved-final-content-write")) throw new Error("Production writes require explicit approval");
const plan = JSON.parse(readFileSync(resolve(planPath), "utf8"));
const held = new Set(["aglaonema-glossy-green", "calathea-network", "fan-leaf-palm", "pencil-cactus", "peperomia-small-leaf", "begonia-red-leaf"]);
const names = new Set(["owner-aglonima-creta-25bf70", "aglaonema-red", "owner-chamodra-palm-052efc", "owner-ehretta-ball-076039", "owner-ehretta-cone-shape-41e817", "owner-howaritha-06857b", "owner-jasmine-grandiflora-d1c6d6", "owner-jasmine-nithidum-412f34", "owner-nephrocephis-hanging-014818", "owner-scindapus-hanging-3a29cd", "owner-begonia-radicans-5b0667", "owner-blue-bell-71a8f8", "owner-kinar-sidra-tree-493d84", "owner-tecomaria-capensis-yellow-bd4432", "diffenbachia-maroba"]);
const scientific = new Set(["owner-jasmine-grandiflora-d1c6d6", "owner-jasmine-nithidum-412f34", "philodendron-green-congo", "owner-howaritha-06857b", "owner-nephrocephis-hanging-014818", "owner-scindapus-hanging-3a29cd", "owner-tecomaria-capensis-yellow-bd4432", "diffenbachia-maroba"]);
if (plan.format !== "qleaves-final-content-proposal-v1" || !Array.isArray(plan.entries) || plan.entries.length > 26 || new Set(plan.entries.map((e: any) => e.id)).size !== plan.entries.length || plan.entries.some((e: any) => held.has(e.slug))) throw new Error("Invalid proposal");
for (const entry of plan.entries) {
  const allowed = new Set<string>(CONTENT_FIELDS);
  if (names.has(entry.slug)) { allowed.add("name"); allowed.add("searchAliases"); }
  if (scientific.has(entry.slug)) allowed.add("scientificName");
  if (["owner-aglonima-creta-25bf70", "owner-chamodra-palm-052efc"].includes(entry.slug)) allowed.add("reviewNote");
  if (!entry.id || !entry.slug || !entry.sku || !Number.isFinite(Date.parse(entry.expected?.updatedAt)) || Object.keys(entry.changes ?? {}).some(key => !allowed.has(key))) throw new Error("Proposal contains an unauthorized product field");
  if (entry.category && (!['owner-aglonima-creta-25bf70', 'owner-chamodra-palm-052efc', 'diffenbachia-maroba'].includes(entry.slug) || Object.keys(entry.category.changes).some(key => key !== (entry.slug === 'diffenbachia-maroba' ? 'sortOrder' : 'reviewNote')))) throw new Error("Proposal contains an unauthorized category change");
  if (entry.media?.length && !["philodendron-green-congo", "diffenbachia-maroba"].includes(entry.slug)) throw new Error("Proposal contains an unauthorized media change");
}
let db: PrismaClient; let disconnect: () => Promise<void>;
if (postgres) {
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL securely"); process.env.QLEAVES_DATABASE_PROVIDER = "postgresql";
  const runtime = await import("../src/lib/prisma.js"); db = runtime.prisma; disconnect = runtime.disconnectDatabase;
} else {
  const path = resolve(sqlite!); if (!/\.db$/i.test(path) || !existsSync(path)) throw new Error("Expected an existing local .db file");
  db = new PrismaClient({ datasourceUrl: `file:${path.replace(/\\/g, "/")}` }); disconnect = () => db.$disconnect();
}
const plainExpected = (entry: any) => ({ ...entry.expected, updatedAt: new Date(entry.expected.updatedAt) });
const productSelect = { id: true, slug: true, sku: true, updatedAt: true, name: true, scientificName: true, searchAliases: true, reviewNote: true, needsReview: true, ...Object.fromEntries(CONTENT_FIELDS.map(k => [k, true])) };
const eq = (left: unknown, right: unknown) => left instanceof Date ? left.toISOString() === right : left === right;
async function inspect(tx: any, entry: any): Promise<string[]> {
  const problems: string[] = [];
  const product = await tx.product.findUnique({ where: { id: entry.id }, select: productSelect });
  if (!product || product.slug !== entry.slug || product.sku !== entry.sku || Object.entries(entry.expected).some(([key, value]) => !eq(product[key], value))) problems.push("product changed since proposal");
  if (entry.category) {
    const category = await tx.productCategory.findUnique({ where: { productId: entry.id }, select: { category: { select: { slug: true } }, sortOrder: true, ownerPriority: true, reviewRequired: true, reviewNote: true } });
    if (JSON.stringify(category) !== JSON.stringify(entry.category.expected)) problems.push("category changed since proposal");
    if (entry.slug === "diffenbachia-maroba") {
      const standard = await tx.product.findUnique({ where: { slug: "dieffenbachia" }, select: { categories: { select: { category: { select: { slug: true } }, sortOrder: true, ownerPriority: true } } } });
      const ref = standard?.categories[0];
      if (!ref || ref.category.slug !== "indoor-premium" || ref.ownerPriority !== entry.category.expected.ownerPriority || ref.sortOrder <= entry.category.changes.sortOrder) problems.push("standard Dieffenbachia order changed");
    }
  }
  for (const image of entry.media ?? []) {
    const current = await tx.productMedia.findUnique({ where: { id: image.id }, select: { productId: true, altText: true, updatedAt: true } });
    if (!current || current.productId !== entry.id || current.altText !== image.old || current.updatedAt.toISOString() !== image.updatedAt) problems.push("media metadata changed since proposal");
  }
  return problems;
}
async function alreadyApplied(tx: any, entry: any): Promise<boolean> {
  if (!Object.keys(entry.changes).length && !entry.category && !entry.media?.length) return false;
  const product = await tx.product.findUnique({ where: { id: entry.id }, select: productSelect });
  if (!product || product.slug !== entry.slug || product.sku !== entry.sku || Object.entries(entry.changes).some(([key, value]) => product[key] !== value)) return false;
  if (entry.category) {
    const category = await tx.productCategory.findUnique({ where: { productId: entry.id }, select: { category: { select: { slug: true } }, sortOrder: true, ownerPriority: true, reviewRequired: true, reviewNote: true } });
    if (JSON.stringify(category) !== JSON.stringify({ ...entry.category.expected, ...entry.category.changes })) return false;
  }
  for (const image of entry.media ?? []) {
    const current = await tx.productMedia.findUnique({ where: { id: image.id }, select: { productId: true, altText: true } });
    if (!current || current.productId !== entry.id || current.altText !== image.next) return false;
  }
  return true;
}
try {
  if (rollbackPath) {
    const backup = JSON.parse(readFileSync(resolve(rollbackPath), "utf8"));
    const planned = new Map<string, any>(plan.entries.map((e: any) => [e.id, e]));
    if (backup.format !== "qleaves-final-content-backup-v1" || !Array.isArray(backup.rows) || new Set(backup.rows.map((e: any) => e.id)).size !== backup.rows.length) throw new Error("Invalid rollback backup");
    for (const row of backup.rows) {
      const original = planned.get(row.id);
      if (!original || row.slug !== original.slug || row.sku !== original.sku || JSON.stringify(row.expected) !== JSON.stringify(original.expected) || JSON.stringify(row.changes) !== JSON.stringify(original.changes) || JSON.stringify(row.category) !== JSON.stringify(original.category) || !Number.isFinite(Date.parse(row.newUpdatedAt)) || (row.media ?? []).some((m: any, i: number) => !original.media?.[i] || m.id !== original.media[i].id || m.old !== original.media[i].old || m.next !== original.media[i].next)) throw new Error("Rollback backup does not match plan");
    }
    const result = await db.$transaction(async tx => {
      const restored: string[] = [], conflicts: string[] = [];
      for (const row of backup.rows) {
        const old = plainExpected(row), after = { ...old, ...row.changes, updatedAt: new Date(row.newUpdatedAt) };
        const current = await tx.product.findUnique({ where: { id: row.id }, select: productSelect as any }) as any;
        let mismatch = !current || current.slug !== row.slug || current.sku !== row.sku || Object.entries(after).some(([key, value]) => value instanceof Date ? current[key]?.getTime() !== value.getTime() : current[key] !== value);
        if (row.category) {
          const category = await tx.productCategory.findUnique({ where: { productId: row.id }, select: { category: { select: { slug: true } }, sortOrder: true, ownerPriority: true, reviewRequired: true, reviewNote: true } });
          mismatch ||= JSON.stringify(category) !== JSON.stringify({ ...row.category.expected, ...row.category.changes });
        }
        for (const image of row.media ?? []) {
          const currentMedia = await tx.productMedia.findUnique({ where: { id: image.id }, select: { productId: true, altText: true, updatedAt: true } });
          mismatch ||= !currentMedia || currentMedia.productId !== row.id || currentMedia.altText !== image.next || currentMedia.updatedAt.toISOString() !== image.newUpdatedAt;
        }
        if (mismatch) { conflicts.push(row.id); continue; }
        const restore = Object.fromEntries(Object.keys(row.changes).map(key => [key, row.expected[key]]));
        const product = await tx.product.updateMany({ where: { id: row.id, slug: row.slug, sku: row.sku, ...after }, data: restore });
        if (product.count !== 1) throw new Error("Concurrent product change; rollback transaction aborted");
        if (row.category) {
          const oldCategory = row.category.expected, next = { ...oldCategory, ...row.category.changes };
          const changes = Object.fromEntries(Object.keys(row.category.changes).map(key => [key, oldCategory[key]]));
          const category = await tx.productCategory.updateMany({ where: { productId: row.id, category: { slug: next.category.slug }, sortOrder: next.sortOrder, ownerPriority: next.ownerPriority, reviewRequired: next.reviewRequired, reviewNote: next.reviewNote }, data: changes });
          if (category.count !== 1) throw new Error("Concurrent category change; rollback transaction aborted");
        }
        for (const image of row.media ?? []) {
          const media = await tx.productMedia.updateMany({ where: { id: image.id, productId: row.id, altText: image.next, updatedAt: new Date(image.newUpdatedAt) }, data: { altText: image.old } });
          if (media.count !== 1) throw new Error("Concurrent media change; rollback transaction aborted");
        }
        restored.push(row.id);
      }
      return { mode: "rollback", restored, conflicts };
    }, { timeout: 60000, isolationLevel: "Serializable" });
    console.log(JSON.stringify(result, null, 2));
  } else if (!apply) {
    const checked = await Promise.all(plan.entries.map(async (e: any) => ({ id: e.id, slug: e.slug, issues: await inspect(db, e), alreadyApplied: await alreadyApplied(db, e) })));
    console.log(JSON.stringify({ mode: "dry-run", ready: checked.filter(x => !x.issues.length && !x.alreadyApplied), alreadyApplied: checked.filter(x => x.alreadyApplied), conflicts: checked.filter(x => x.issues.length && !x.alreadyApplied), deferred: [...held], sourceIssues: plan.issues }, null, 2));
  } else {
    const result = await db.$transaction(async tx => {
      const updated: string[] = [], unchanged: string[] = [], alreadyDone: string[] = [], conflicts: object[] = [], backupRows: object[] = [];
      for (const entry of plan.entries) {
        const issues = await inspect(tx, entry); if (issues.length) { if (await alreadyApplied(tx, entry)) alreadyDone.push(entry.id); else conflicts.push({ id: entry.id, slug: entry.slug, issues }); continue; }
        if (!Object.keys(entry.changes).length && !entry.category && !entry.media?.length) { unchanged.push(entry.id); continue; }
        const updatedProduct = await tx.product.updateMany({ where: { id: entry.id, slug: entry.slug, sku: entry.sku, ...plainExpected(entry) }, data: entry.changes });
        if (updatedProduct.count !== 1) throw new Error("Concurrent product change; transaction rolled back");
        if (entry.category) {
          const c = entry.category.expected;
          const changed = await tx.productCategory.updateMany({ where: { productId: entry.id, category: { slug: c.category.slug }, sortOrder: c.sortOrder, ownerPriority: c.ownerPriority, reviewRequired: c.reviewRequired, reviewNote: c.reviewNote }, data: entry.category.changes });
          if (changed.count !== 1) throw new Error("Concurrent category change; transaction rolled back");
        }
        const newMedia: object[] = [];
        for (const image of entry.media ?? []) {
          const changed = await tx.productMedia.updateMany({ where: { id: image.id, productId: entry.id, altText: image.old, updatedAt: new Date(image.updatedAt) }, data: { altText: image.next } });
          if (changed.count !== 1) throw new Error("Concurrent media change; transaction rolled back");
          const saved = await tx.productMedia.findUniqueOrThrow({ where: { id: image.id }, select: { updatedAt: true } });
          newMedia.push({ ...image, newUpdatedAt: saved.updatedAt });
        }
        const saved = await tx.product.findUniqueOrThrow({ where: { id: entry.id }, select: { updatedAt: true } });
        updated.push(entry.id); backupRows.push({ ...entry, newUpdatedAt: saved.updatedAt, media: newMedia });
      }
      writeFileSync(resolve(backupPath!), JSON.stringify({ format: "qleaves-final-content-backup-v1", rows: backupRows }, null, 2), { encoding: "utf8", flag: "wx", mode: 0o600 });
      return { mode: "applied", updated, unchanged, alreadyApplied: alreadyDone, conflicts, deferred: [...held], backup: resolve(backupPath!) };
    }, { timeout: 60000, isolationLevel: "Serializable" });
    console.log(JSON.stringify(result, null, 2));
  }
} finally { await disconnect(); }
