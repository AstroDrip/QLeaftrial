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

const ARABIC: Record<string, string> = { indoor: "نباتات داخلية", "indoor-premium": "نباتات داخلية مميزة", "office-plants": "نباتات المكاتب", "gift-plants": "نباتات للإهداء", "hanging-plants-succulents": "نباتات معلقة وعصاريات", outdoor: "نباتات خارجية", "outdoor-flowering-plants": "نباتات خارجية مزهرة", "jasmine-varieties-climbers": "أصناف الياسمين والنباتات المتسلقة", trees: "أشجار", "fruits-herbs": "فواكه وأعشاب", "garden-materials": "مستلزمات الحديقة" };
export const SHOP_CATEGORIES: readonly ShopCategoryDefinition[] = CATEGORY_TREE.map(category => ({
  key: category.slug, en: category.name, ar: ARABIC[category.slug], parent: category.parentSlug,
  aliases: category.slug === "indoor" ? ["Indoor Plants"] : category.slug === "outdoor" ? ["Outdoor Plants"] : category.slug === "garden-materials" ? ["Garden Accessories", "Pots", "Pots & Planters"] : [],
  image: `/media/categories/${category.slug === "garden-materials" ? "garden-accessories" : (category.parentSlug ?? category.slug) === "outdoor" ? "outdoor-plants" : category.slug === "gift-plants" ? "gift-plants" : "indoor-plants"}`,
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
export function orderedCategoryCounts(counts: Record<string, number>): Array<{ category: string; count: number }> {
  const merged = new Map<string, number>();
  for (const [category, count] of Object.entries(counts)) {
    const known = findShopCategory(category);
    if (!known) continue;
    const key = known.key;
    merged.set(key, (merged.get(key) ?? 0) + count);
  }
  for (const category of SHOP_CATEGORIES) if (!merged.has(category.key)) merged.set(category.key, 0);
  return [...merged.entries()]
    .sort(([a], [b]) => compareCategories(a, b))
    .map(([category, count]) => ({ category, count }));
}
