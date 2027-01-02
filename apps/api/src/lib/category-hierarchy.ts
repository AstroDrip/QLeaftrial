/** Owner-supplied tree. Legacy category strings are intentionally not aliases. */
export const CATEGORY_TREE = [
  { slug: "indoor", name: "Indoor Plants", parentSlug: null, sortOrder: 1 },
  { slug: "indoor-premium", name: "Indoor Premium", parentSlug: "indoor", sortOrder: 1 },
  { slug: "office-plants", name: "Office Plants", parentSlug: "indoor", sortOrder: 2 },
  { slug: "gift-plants", name: "Gift Plants", parentSlug: "indoor", sortOrder: 3 },
  { slug: "hanging-plants-succulents", name: "Hanging Plants and Succulents", parentSlug: "indoor", sortOrder: 4 },
  { slug: "rare-exotic-plants", name: "Rare and Exotic Plants", parentSlug: "indoor", sortOrder: 5 },
  { slug: "bougainvillea", name: "Bougainvillea", parentSlug: "indoor", sortOrder: 6 },
  { slug: "outdoor", name: "Outdoor Plants", parentSlug: null, sortOrder: 2 },
  { slug: "outdoor-flowering-plants", name: "Outdoor Flowering Plants", parentSlug: "outdoor", sortOrder: 1 },
  { slug: "jasmine-varieties-climbers", name: "Jasmine Varieties and Climbers", parentSlug: "outdoor", sortOrder: 2 },
  { slug: "trees", name: "Trees", parentSlug: "outdoor", sortOrder: 3 },
  { slug: "fruits-herbs", name: "Fruits and Herbs", parentSlug: "outdoor", sortOrder: 4 },
  { slug: "seasonal", name: "Seasonal", parentSlug: "outdoor", sortOrder: 5 },
  { slug: "garden-materials", name: "Garden Tools and Materials", parentSlug: null, sortOrder: 3 },
] as const;

export function isAssignableCategory(slug: string): boolean {
  return CATEGORY_TREE.some(category => category.slug === slug && (category.parentSlug !== null || slug === "garden-materials"));
}

export type CategoryPlacement = { productId: string; ownerPriority: boolean; sortOrder: number };
// Zero is automatic, even when the owner-priority checkbox is on. Existing positive values are not rewritten.
function priorityTier(placement: CategoryPlacement): number {
  return placement.sortOrder === 0 ? 2 : placement.ownerPriority ? 0 : 1;
}

// Stable pseudo-random rank from the product ID. No clock, session, database writes or random comparator.
function automaticRank(id: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 0x01000193);
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
  return (hash ^ (hash >>> 16)) >>> 0;
}

export function compareCategoryPlacements(a: CategoryPlacement, b: CategoryPlacement): number {
  const tier = priorityTier(a) - priorityTier(b);
  if (tier) return tier;
  const order = a.sortOrder === 0 ? automaticRank(a.productId) - automaticRank(b.productId) : a.sortOrder - b.sortOrder;
  return order || (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0);
}

export function categoryDescendantSlugs(slug: string): string[] {
  return CATEGORY_TREE.filter(category => category.slug === slug || category.parentSlug === slug).map(category => category.slug);
}

export type PublicCategoryFields = { categoryParent?: string | null; categoryPriority?: boolean; categorySortOrder?: number };
export const categorySelection = { select: { ownerPriority: true, sortOrder: true, category: { select: { slug: true, nameAr: true, parent: { select: { slug: true } } } } } } as const;
export type CategoryRelation = { ownerPriority: boolean; sortOrder: number; category: { slug: string; nameAr: string | null; parent: { slug: string } | null } };
export function publicCategoryFields(categories: CategoryRelation[] | undefined) {
  const link = categories?.[0];
  return { category: link?.category.slug ?? "", categoryAr: link?.category.nameAr ?? null, categoryParent: link?.category.parent?.slug ?? null, categoryPriority: link?.ownerPriority ?? false, categorySortOrder: link?.sortOrder ?? 2147483647 };
}
type CategorizedProduct = PublicCategoryFields & { id: string };
function placementOf(product: CategorizedProduct): CategoryPlacement {
  return { productId: product.id, ownerPriority: product.categoryPriority ?? false, sortOrder: product.categorySortOrder ?? 2147483647 };
}
export function compareCategorizedProducts(a: CategorizedProduct, b: CategorizedProduct) {
  return compareCategoryPlacements(placementOf(a), placementOf(b));
}

/** All Plants: round-robin populated categories within each explicit priority tier, then the fixed automatic tail.
 * A filtered category and the homepage shelves keep their usual owner ordering. Sort before slicing any page. */
export function orderCatalogueProducts<T extends CategorizedProduct & { category: string }>(
  products: readonly T[], mixCategories: boolean, categoryOrder?: readonly string[],
): T[] {
  const ordered = [...products].sort(compareCategorizedProducts);
  if (!mixCategories) return ordered;
  const categories = [...new Set([...(categoryOrder ?? []), ...CATEGORY_TREE.map(category => category.slug)])].filter(isAssignableCategory);
  const known = new Set(categories);
  const groups = [new Map<string, T[]>(), new Map<string, T[]>()];
  const unassigned: T[][] = [[], []];
  const automatic: T[] = [];
  for (const product of ordered) {
    const tier = priorityTier(placementOf(product));
    if (tier === 2) { automatic.push(product); continue; }
    // Old snapshots without a relation must not gain a category from their legacy label.
    if (product.categorySortOrder === undefined || !known.has(product.category)) { unassigned[tier].push(product); continue; }
    const bucket = groups[tier].get(product.category) ?? [];
    bucket.push(product);
    groups[tier].set(product.category, bucket);
  }
  const result: T[] = [];
  for (let tier = 0; tier < groups.length; tier++) {
    // Keep category priority as the order within each round, never skip or repeat an item.
    const queues = categories.map(category => groups[tier].get(category) ?? []).filter(queue => queue.length);
    const rounds = queues.reduce((max, queue) => Math.max(max, queue.length), 0);
    for (let index = 0; index < rounds; index++) {
      for (const queue of queues) if (index < queue.length) result.push(queue[index]);
    }
    result.push(...unassigned[tier]);
  }
  return result.concat(automatic);
}
