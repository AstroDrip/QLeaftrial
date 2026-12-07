/** Owner-supplied tree. Legacy category strings are intentionally not aliases. */
export const CATEGORY_TREE = [
  { slug: "indoor", name: "Indoor Plants", parentSlug: null, sortOrder: 1 },
  { slug: "indoor-premium", name: "Indoor Premium", parentSlug: "indoor", sortOrder: 1 },
  { slug: "office-plants", name: "Office Plants", parentSlug: "indoor", sortOrder: 2 },
  { slug: "gift-plants", name: "Gift Plants", parentSlug: "indoor", sortOrder: 3 },
  { slug: "hanging-plants-succulents", name: "Hanging Plants and Succulents", parentSlug: "indoor", sortOrder: 4 },
  { slug: "outdoor", name: "Outdoor Plants", parentSlug: null, sortOrder: 2 },
  { slug: "outdoor-flowering-plants", name: "Outdoor Flowering Plants", parentSlug: "outdoor", sortOrder: 1 },
  { slug: "jasmine-varieties-climbers", name: "Jasmine Varieties and Climbers", parentSlug: "outdoor", sortOrder: 2 },
  { slug: "trees", name: "Trees", parentSlug: "outdoor", sortOrder: 3 },
  { slug: "fruits-herbs", name: "Fruits and Herbs", parentSlug: "outdoor", sortOrder: 4 },
  { slug: "garden-materials", name: "Garden Tools and Materials", parentSlug: null, sortOrder: 3 },
] as const;

export function isAssignableCategory(slug: string): boolean {
  return CATEGORY_TREE.some(category => category.slug === slug && (category.parentSlug !== null || slug === "garden-materials"));
}

export type CategoryPlacement = { productId: string; ownerPriority: boolean; sortOrder: number };
export function compareCategoryPlacements(a: CategoryPlacement, b: CategoryPlacement): number {
  return Number(b.ownerPriority) - Number(a.ownerPriority) || a.sortOrder - b.sortOrder || a.productId.localeCompare(b.productId);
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
export function compareCategorizedProducts(a: PublicCategoryFields & { id: string }, b: PublicCategoryFields & { id: string }) {
  return compareCategoryPlacements({ productId: a.id, ownerPriority: a.categoryPriority ?? false, sortOrder: a.categorySortOrder ?? 2147483647 }, { productId: b.id, ownerPriority: b.categoryPriority ?? false, sortOrder: b.categorySortOrder ?? 2147483647 });
}
