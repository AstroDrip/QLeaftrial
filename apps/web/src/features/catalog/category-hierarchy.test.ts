import { describe, expect, it } from "vitest";
import { catalogueListResponse } from "./catalogue-view";
import { categoryCounts } from "./catalogue-client";
import type { CatalogueProduct } from "./catalogue-types";

const product = (id: string, extra: Partial<CatalogueProduct> = {}): CatalogueProduct => ({ id, slug: id, name: id, nameAr: null, description: "", descriptionAr: null, category: "office-plants", categoryAr: "نباتات المكاتب", categoryParent: "indoor", categoryPriority: false, categorySortOrder: 10000, light: null, lightAr: null, priceQar: 0, stock: 0, inStock: false, image: null, media: [], ...extra });
describe("relation-backed saved catalogue", () => {
  it("counts parent and leaf membership once and keeps every tail product", () => {
    const products = [product("tail"), product("first", { categoryPriority: true, categorySortOrder: 1 }), product("second", { categoryPriority: true, categorySortOrder: 2 })];
    expect(categoryCounts(products)).toEqual(expect.arrayContaining([expect.objectContaining({ category: "indoor", count: 3 }), expect.objectContaining({ category: "office-plants", count: 3 })]));
    for (const category of ["indoor", "office-plants"]) expect(catalogueListResponse(products, { category }).items.map(item => item.id)).toEqual(["first", "second", "tail"]);
    expect(catalogueListResponse(products, { q: "indoor" }).totalItems).toBe(3);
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
