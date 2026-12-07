import type { Prisma } from "../../generated/sqlite/index.js";
import { CATEGORY_TREE, isAssignableCategory } from "./category-hierarchy.js";
import { SHOP_CATEGORIES } from "./shop-categories.js";

export type PlacementRow = { productId: string; sku: string; slug: string; published: string; topLevel: string; subcategory: string; ownerPriority: string; sortOrder: string; reviewRequired: string; mappingConfidence: string; mappingNote: string };

/** RFC-style CSV reader: quoted commas/newlines and doubled quotes remain intact. */
export function parsePlacementCsv(text: string): PlacementRow[] {
  const rows: string[][] = []; let row: string[] = [], field = "", quoted = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') { if (quoted && text[i + 1] === '"') { field += '"'; i++; } else quoted = !quoted; }
    else if (!quoted && (char === "," || char === "\n")) {
      row.push(field.replace(/\r$/, "")); field = "";
      if (char === "\n") { if (row.some(Boolean)) rows.push(row); row = []; }
    } else field += char;
  }
  if (quoted) throw new Error("Unclosed CSV quotation");
  if (field || row.length) { row.push(field.replace(/\r$/, "")); rows.push(row); }
  const headers = rows.shift() ?? [];
  const required = ["productId", "sku", "slug", "published", "topLevel", "subcategory", "ownerPriority", "sortOrder", "reviewRequired", "mappingConfidence", "mappingNote"];
  if (!required.every(name => headers.includes(name))) throw new Error("Missing placement CSV columns");
  return rows.map(values => {
    if (values.length !== headers.length) throw new Error("Invalid placement row width");
    return Object.fromEntries(headers.map((key, i) => [key, values[i]])) as PlacementRow;
  });
}

export function plannedPlacement(row: PlacementRow) {
  const definition = CATEGORY_TREE.find(category => category.name === row.subcategory || (row.subcategory === "Garden Materials" && category.slug === "garden-materials"));
  if (!definition || !isAssignableCategory(definition.slug)) throw new Error(`Unsupported assignment: ${row.subcategory}`);
  const parent = definition.parentSlug ? CATEGORY_TREE.find(category => category.slug === definition.parentSlug)! : definition;
  const legacyRoot: Record<string, string> = { Indoor: "Indoor Plants", Outdoor: "Outdoor Plants", "Garden Materials": "Garden Tools and Materials" };
  if (parent.name !== (legacyRoot[row.topLevel] ?? row.topLevel)) throw new Error(`Wrong parent for ${row.subcategory}`);
  const sortOrder = Number(row.sortOrder);
  if (!/^\d+$/.test(row.sortOrder) || !Number.isSafeInteger(sortOrder) || sortOrder > 2147483647) throw new Error("Invalid sort order");
  for (const value of [row.ownerPriority, row.published, row.reviewRequired]) if (!/^(true|false)$/i.test(value)) throw new Error("Invalid boolean");
  return { slug: definition.slug, ownerPriority: row.ownerPriority.toLowerCase() === "true", sortOrder,
    reviewRequired: row.reviewRequired.toLowerCase() === "true" || /confirm|related|size\/form/i.test(row.mappingConfidence),
    reviewNote: `${row.mappingConfidence}: ${row.mappingNote}` };
}

export async function ensureCategories(tx: Prisma.TransactionClient) {
  const ids = new Map<string, string>();
  for (const definition of CATEGORY_TREE) {
    const parentId = definition.parentSlug ? ids.get(definition.parentSlug)! : null;
    const category = await tx.category.upsert({ where: { slug: definition.slug }, update: {}, create: { slug: definition.slug, name: definition.name, nameAr: SHOP_CATEGORIES.find(c => c.key === definition.slug)?.ar, parentId, sortOrder: definition.sortOrder } });
    if (category.parentId !== parentId) throw new Error(`Existing category hierarchy differs: ${category.slug}`);
    ids.set(category.slug, category.id);
  }
  return ids;
}

export async function inspectCategoryPlan(tx: Prisma.TransactionClient, rows: PlacementRow[]) {
  const [products, media, inventory] = await Promise.all([tx.product.findMany({ orderBy: { id: "asc" } }), tx.productMedia.findMany({ orderBy: { id: "asc" } }), tx.inventory.findMany({ orderBy: { productId: "asc" } })]);
  const byId = new Map(products.map(product => [product.id, product]));
  const issues: string[] = [];
  if (rows.length !== 124 || new Set(rows.map(row => row.productId)).size !== 124) issues.push("Expected 124 distinct placement IDs");
  if (products.length !== 124 || media.length !== 280) issues.push(`Target totals differ: ${products.length} products, ${media.length} media`);
  if (products.filter(p => p.priceQar === 0).length !== 90 || products.filter(p => !p.published).length !== 7) issues.push("Price/publication baseline differs");
  for (const row of rows) {
    plannedPlacement(row);
    const product = byId.get(row.productId);
    if (!product || product.sku !== row.sku || product.slug !== row.slug || product.published !== (row.published.toLowerCase() === "true")) issues.push(`Identity/publication mismatch: ${row.productId}`);
  }
  if (media.some(item => !byId.has(item.productId))) issues.push("Orphan media found");
  return { issues, products, media, inventory };
}

/** Call inside a transaction. No Product, ProductMedia or Inventory writes. */
export async function applyCategoryPlan(tx: Prisma.TransactionClient, rows: PlacementRow[]) {
  const before = await inspectCategoryPlan(tx, rows);
  if (before.issues.length) throw new Error(before.issues.join("\n"));
  const ids = await ensureCategories(tx);
  for (const row of rows) {
    const { slug, ...placement } = plannedPlacement(row);
    const data = { ...placement, categoryId: ids.get(slug)! };
    const existing = await tx.productCategory.findUnique({ where: { productId: row.productId } });
    if (existing) {
      if (Object.entries(data).some(([key, value]) => existing[key as keyof typeof existing] !== value)) throw new Error(`Existing assignment differs; refusing overwrite: ${row.productId}`);
    } else await tx.productCategory.create({ data: { productId: row.productId, ...data } });
  }
  const after = await inspectCategoryPlan(tx, rows);
  for (const key of ["products", "media", "inventory"] as const) if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) throw new Error(`Preservation check failed: ${key}`);
  if (await tx.productCategory.count() !== 124) throw new Error("Expected exactly 124 category links");
  await tx.category.updateMany({ data: { updatedAt: new Date() } });
  return { products: 124, media: 280, links: 124, reviewTasks: rows.filter(row => plannedPlacement(row).reviewRequired).length };
}
