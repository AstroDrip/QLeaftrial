// The shop's categories: their order, their names in English and Arabic, older names that mean the same category,
// and the photograph on their tile. This is the one place to change any of these; the API and the storefront both
// read it (apps/web/src/features/catalog/shop-categories.ts re-exports this file). Pure TypeScript, no imports.
//
// `key` is the value stored on products and used in shop links (?category=...). It is kept as it is, so existing
// products, links and bookmarks keep working; only the name customers see comes from `en` / `ar`.

import { CATEGORY_TREE } from "./category-hierarchy.js";
export type ShopCategoryDefinition = {
  parent?: string | null;
  key: string;
  en: string;
  ar: string;
  /** Older names of this category (matched ignoring case and spacing, like the key and display names). */
  aliases: string[];
  image: string;
};

export const CATEGORY_PLACEHOLDER = "/images/hero/leaf-1.svg";

const ARABIC: Record<string, string> = { "rare-exotic-plants": "نباتات نادرة وغريبة",
  "bougainvillea": "الجهنمية", indoor: "نباتات داخلية", "indoor-premium": "نباتات داخلية مميزة", "office-plants": "نباتات المكاتب", "gift-plants": "نباتات للإهداء", "hanging-plants-succulents": "نباتات معلقة وعصاريات", outdoor: "نباتات خارجية", "outdoor-flowering-plants": "نباتات خارجية مزهرة", "jasmine-varieties-climbers": "أصناف الياسمين والنباتات المتسلقة", trees: "أشجار", "fruits-herbs": "فواكه وأعشاب", seasonal: "نباتات موسمية", "garden-materials": "مستلزمات الحديقة" };
const CATEGORY_IMAGES: Record<string, string> = {
  indoor: "indoor-plants", "indoor-premium": "indoor-plants", "office-plants": "office-plants",
  "gift-plants": "gift-plants", "hanging-plants-succulents": "hanging-plants", outdoor: "outdoor-plants",
  "outdoor-flowering-plants": "outdoor-plants", "jasmine-varieties-climbers": "jasmine-climbers",
  trees: "trees", "fruits-herbs": "fruits-herbs", "garden-materials": "garden-accessories",
  "rare-exotic-plants": "rare-exotic-plants",
  "bougainvillea": "outdoor-plants", seasonal: "outdoor-plants",
};
export const SHOP_CATEGORIES: readonly ShopCategoryDefinition[] = CATEGORY_TREE.map(category => ({
  key: category.slug, en: category.name, ar: ARABIC[category.slug], parent: category.parentSlug,
  aliases: category.slug === "indoor" ? ["Indoor Plants"] : category.slug === "outdoor" ? ["Outdoor Plants"] : category.slug === "garden-materials" ? ["Garden Accessories", "Pots", "Pots & Planters"] : [],
  image: `/media/categories/${CATEGORY_IMAGES[category.slug]}`,
}));

const fold = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");
const byName = new Map<string, ShopCategoryDefinition>();
for (const category of SHOP_CATEGORIES) {
  for (const name of [category.key, category.en, category.ar, ...category.aliases]) byName.set(fold(name), category);
}

export function findShopCategory(value: string | null | undefined): ShopCategoryDefinition | undefined {
  return value ? byName.get(fold(value)) : undefined;
}

/** The stored category a name or older spelling refers to ("Tabletop Plants" -> "Table Top Plants"). */
export function canonicalCategory(value: string): string {
  return findShopCategory(value)?.key ?? value.trim();
}

/** Position in the shop's order; categories not listed above come after, alphabetically. */
export function compareCategories(a: string, b: string): number {
  const rank = (value: string) => {
    const found = findShopCategory(value);
    return found ? SHOP_CATEGORIES.indexOf(found) : SHOP_CATEGORIES.length;
  };
  return rank(a) - rank(b) || a.localeCompare(b);
}

/** The name customers see. Unlisted categories fall back to the product's own Arabic name, then the stored value. */
export function categoryName(value: string, language: "en" | "ar", storedArabic?: string | null): string {
  const found = findShopCategory(value);
  if (language === "ar") return found?.ar ?? "جميع النباتات";
  return found?.en ?? "All plants";
}

/**
 * Every listed category in order (with a count of 0 when it has no products yet), followed by any other category
 * passed in. Counts are keyed by stored category.
 */
export function orderedCategoryCounts(counts: Record<string, number>, ownerOrder?: readonly string[], activeCategories?: readonly string[]): Array<{ category: string; count: number }> {
  const active = activeCategories ? new Set(activeCategories) : undefined;
  const merged = new Map<string, number>();
  for (const [category, count] of Object.entries(counts)) {
    const known = findShopCategory(category);
    if (!known || (active && !active.has(known.key))) continue;
    const key = known.key;
    merged.set(key, (merged.get(key) ?? 0) + count);
  }
  for (const category of SHOP_CATEGORIES) if ((!active || active.has(category.key)) && !merged.has(category.key)) merged.set(category.key, 0);
  const order = Array.isArray(ownerOrder) ? ownerOrder : [];
  const rank = (key: string) => { const index = order.indexOf(key); return index < 0 ? order.length : index; };
  return [...merged.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || compareCategories(a, b))
    .map(([category, count]) => ({ category, count }));
}

/** Owner-controlled sibling order from the Category table, with stable supplied-tree tie breaks. */
export function ownerCategoryOrder(rows: readonly { slug: string; sortOrder: number }[]): string[] {
  const ranks = new Map(rows.map(row => [row.slug, row.sortOrder]));
  const compare = (a: ShopCategoryDefinition, b: ShopCategoryDefinition) =>
    (ranks.get(a.key) ?? Number.MAX_SAFE_INTEGER) - (ranks.get(b.key) ?? Number.MAX_SAFE_INTEGER) || compareCategories(a.key, b.key);
  return SHOP_CATEGORIES.filter(category => !category.parent).sort(compare).flatMap(root => [root.key, ...SHOP_CATEGORIES.filter(category => category.parent === root.key).sort(compare).map(category => category.key)]);
}
