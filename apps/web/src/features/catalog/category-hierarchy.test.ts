import { describe, expect, it } from "vitest";
import { catalogueListResponse } from "./catalogue-view";
import { categoryCounts } from "./catalogue-client";
import { orderedCategoryCounts } from "./shop-categories";
import type { CatalogueProduct } from "./catalogue-types";

const product = (id: string, extra: Partial<CatalogueProduct> = {}): CatalogueProduct => ({ id, slug: id, name: id, nameAr: null, description: "", descriptionAr: null, category: "office-plants", categoryAr: "نباتات المكاتب", categoryParent: "indoor", categoryPriority: false, categorySortOrder: 10000, light: null, lightAr: null, priceQar: 0, image: null, media: [], ...extra });
describe("relation-backed saved catalogue", () => {
  it("limits live category navigation to active category branches", () => {
    expect(orderedCategoryCounts({ indoor: 3, "indoor-premium": 2, trees: 0 }, undefined, ["indoor", "indoor-premium"]).map(item => item.category))
      .toEqual(["indoor", "indoor-premium"]);
  });
  it("counts parent and leaf membership once and keeps every tail product", () => {
    const products = [product("tail"), product("first", { categoryPriority: true, categorySortOrder: 1 }), product("second", { categoryPriority: true, categorySortOrder: 2 })];
    expect(categoryCounts(products)).toEqual(expect.arrayContaining([expect.objectContaining({ category: "indoor", count: 3 }), expect.objectContaining({ category: "office-plants", count: 3 })]));
    for (const category of ["indoor", "office-plants"]) expect(catalogueListResponse(products, { category }).items.map(item => item.id)).toEqual(["first", "second", "tail"]);
    expect(catalogueListResponse(products, { q: "indoor" }).totalItems).toBe(3);
  });
  it("counts Rare and Exotic as a fifth indoor sibling, not a child of Indoor Premium", () => {
    const rare = product("rare", { category: "rare-exotic-plants", categoryParent: "indoor", categorySortOrder: 0 });
    const premium = product("premium", { category: "indoor-premium", categoryParent: "indoor", categorySortOrder: 1 });
    expect(catalogueListResponse([rare, premium], { category: "indoor" }).items.map(item => item.id)).toEqual(["premium", "rare"]);
    expect(catalogueListResponse([rare, premium], { category: "rare-exotic-plants" }).items.map(item => item.id)).toEqual(["rare"]);
    expect(catalogueListResponse([rare, premium], { category: "indoor-premium" }).items.map(item => item.id)).toEqual(["premium"]);
    expect(categoryCounts([rare, premium])).toEqual(expect.arrayContaining([expect.objectContaining({ category: "indoor", count: 2 }), expect.objectContaining({ category: "rare-exotic-plants", count: 1 })]));
  });
  it("keeps Seasonal under Outdoor and includes its products in the Outdoor collection", () => {
    const seasonal = product("seasonal", { category: "seasonal", categoryParent: "outdoor", categorySortOrder: 1 });
    expect(catalogueListResponse([seasonal], { category: "seasonal" }).items.map(item => item.id)).toEqual(["seasonal"]);
    expect(catalogueListResponse([seasonal], { category: "outdoor" }).items.map(item => item.id)).toEqual(["seasonal"]);
    expect(categoryCounts([seasonal])).toEqual(expect.arrayContaining([expect.objectContaining({ category: "outdoor", count: 1 }), expect.objectContaining({ category: "seasonal", count: 1 })]));
  });
  it("keeps legacy snapshot products available without using legacy classifications", () => {
    const legacy = product("legacy", { category: "Indoor Plants", categoryAr: "تصنيف قديم", categorySortOrder: undefined, categoryParent: undefined });
    expect(catalogueListResponse([legacy], {}).items[0].category).toBe("");
    expect(catalogueListResponse([legacy], { category: "indoor" }).items).toEqual([]);
    expect(categoryCounts([legacy])).toEqual([]);
  });
  it("keeps Garden Materials directly under its root and supports explicit price sorting", () => {
    const products = [product("soil", { category: "garden-materials", categoryParent: null, categoryPriority: true, priceQar: 50 }), product("office", { priceQar: 0 })];
    expect(catalogueListResponse(products, { category: "garden-materials" }).items.map(item => item.id)).toEqual(["soil"]);
    expect(catalogueListResponse(products, { sort: "price-asc" }).items.map(item => item.id)).toEqual(["office", "soil"]);
  });
});
