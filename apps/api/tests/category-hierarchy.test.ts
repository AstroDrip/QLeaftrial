import { describe, expect, it } from "vitest";
import { CATEGORY_TREE, categoryDescendantSlugs, compareCategoryPlacements, isAssignableCategory, orderCatalogueProducts } from "../src/lib/category-hierarchy";

describe("owner category hierarchy", () => {
  it("contains three roots and eleven supplied children", () => {
    expect(CATEGORY_TREE.filter(category => category.parentSlug === null).map(category => category.name)).toEqual(["Indoor Plants", "Outdoor Plants", "Garden Tools and Materials"]);
    expect(categoryDescendantSlugs("indoor")).toEqual(["indoor", "indoor-premium", "office-plants", "gift-plants", "hanging-plants-succulents", "rare-exotic-plants", "bougainvillea"]);
    expect(categoryDescendantSlugs("outdoor")).toEqual(["outdoor", "outdoor-flowering-plants", "jasmine-varieties-climbers", "trees", "fruits-herbs", "seasonal"]);
    expect(categoryDescendantSlugs("garden-materials")).toEqual(["garden-materials"]);
    expect(new Set(CATEGORY_TREE.map(category => category.slug)).size).toBe(14);
    expect(CATEGORY_TREE.find(category => category.slug === "seasonal")?.parentSlug).toBe("outdoor");
    expect(CATEGORY_TREE.find(category => category.slug === "rare-exotic-plants")?.parentSlug).toBe("indoor");
    expect(CATEGORY_TREE.find(category => category.slug === "bougainvillea")?.parentSlug).toBe("indoor");
    expect(CATEGORY_TREE.find(category => category.slug === "bougainvillea")?.sortOrder).toBe(6);
  });

  it("accepts supplied leaves but rejects roots, legacy labels and invented children", () => {
    expect(isAssignableCategory("office-plants")).toBe(true);
    expect(isAssignableCategory("rare-exotic-plants")).toBe(true);
    expect(isAssignableCategory("bougainvillea")).toBe(true);
    expect(isAssignableCategory("seasonal")).toBe(true);
    expect(isAssignableCategory("outdoor")).toBe(false);
    expect(isAssignableCategory("indoor")).toBe(false);
    expect(categoryDescendantSlugs("indoor-premium")).toEqual(["indoor-premium"]);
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
    const order = [...rows].sort(compareCategoryPlacements).map(row => row.productId);
    expect(order.slice(0, 2)).toEqual(["owner-a", "owner-b"]);
    expect(order.slice(2).sort()).toEqual(["tail-a", "tail-b"]);
    expect([...rows].reverse().sort(compareCategoryPlacements).map(row => row.productId)).toEqual(order);
    expect(rows).toHaveLength(4);
  });
  it("mixes explicit priority tiers by category, keeps positive ties, and fixes the zero tail", () => {
    const item = (id: string, category: string, categorySortOrder: number, categoryPriority = false) => ({ id, category, categorySortOrder, categoryPriority });
    const rows = [item("i2", "indoor-premium", 2, true), item("i1b", "indoor-premium", 1, true), item("o1", "office-plants", 1, true), item("i1a", "indoor-premium", 1, true), item("g1", "gift-plants", 1), item("i3", "indoor-premium", 3), ...Array.from({ length: 12 }, (_, index) => item(`auto-${index}`, "rare-exotic-plants", 0, index % 2 === 0))];
    const ids = orderCatalogueProducts(rows, true).map(row => row.id);
    expect(ids.slice(0, 6)).toEqual(["i1a", "o1", "i1b", "i2", "i3", "g1"]);
    expect(new Set(ids).size).toBe(rows.length);
    expect(ids.slice(6)).not.toEqual(rows.slice(6).map(row => row.id));
    expect(orderCatalogueProducts([...rows].reverse(), true).map(row => row.id)).toEqual(ids);
    expect(orderCatalogueProducts(rows.map(row => row.categorySortOrder === 0 ? { ...row, categoryPriority: !row.categoryPriority } : row), true).map(row => row.id)).toEqual(ids);
    expect(orderCatalogueProducts(rows, true, ["office-plants", "indoor-premium", "gift-plants"])[0].id).toBe("o1");
    expect(orderCatalogueProducts(rows, false).slice(0, 4).map(row => row.id)).toEqual(["i1a", "i1b", "o1", "i2"]);
  });
});
