import { describe, expect, it } from "vitest";
import { CATEGORY_TREE, categoryDescendantSlugs, compareCategoryPlacements, isAssignableCategory } from "../src/lib/category-hierarchy";

describe("owner category hierarchy", () => {
  it("contains three roots and exactly the eight supplied children", () => {
    expect(CATEGORY_TREE.filter(category => category.parentSlug === null).map(category => category.name)).toEqual(["Indoor Plants", "Outdoor Plants", "Garden Tools and Materials"]);
    expect(categoryDescendantSlugs("indoor")).toEqual(["indoor", "indoor-premium", "office-plants", "gift-plants", "hanging-plants-succulents"]);
    expect(categoryDescendantSlugs("outdoor")).toEqual(["outdoor", "outdoor-flowering-plants", "jasmine-varieties-climbers", "trees", "fruits-herbs"]);
    expect(categoryDescendantSlugs("garden-materials")).toEqual(["garden-materials"]);
    expect(new Set(CATEGORY_TREE.map(category => category.slug)).size).toBe(11);
  });

  it("accepts supplied leaves but rejects roots, legacy labels and invented children", () => {
    expect(isAssignableCategory("office-plants")).toBe(true);
    expect(isAssignableCategory("garden-materials")).toBe(true);
    for (const slug of ["indoor", "outdoor", "Indoor Plants", "fertilizers", "unknown"]) expect(isAssignableCategory(slug)).toBe(false);
  });

  it("puts owner products first in supplied order and retains the complete stable tail", () => {
    const rows = [
      { productId: "tail-b", ownerPriority: false, sortOrder: 0 },
      { productId: "owner-b", ownerPriority: true, sortOrder: 20 },
      { productId: "tail-a", ownerPriority: false, sortOrder: 0 },
      { productId: "owner-a", ownerPriority: true, sortOrder: 10 },
    ];
    expect([...rows].sort(compareCategoryPlacements).map(row => row.productId)).toEqual(["owner-a", "owner-b", "tail-a", "tail-b"]);
    expect(rows).toHaveLength(4);
  });
});
