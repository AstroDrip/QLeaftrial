import { describe, expect, it } from "vitest";
import { canonicalCategory, categoryName, orderedCategoryCounts, SHOP_CATEGORIES } from "../src/lib/shop-categories";

describe("owner category navigation", () => {
  it("lists roots and their children in owner order", () => {
    expect(SHOP_CATEGORIES.map(category => category.en)).toEqual(["Indoor Plants", "Indoor Premium", "Office Plants", "Gift Plants", "Hanging Plants and Succulents", "Rare and Exotic Plants", "Bougainvillea", "Outdoor Plants", "Outdoor Flowering Plants", "Jasmine Varieties and Climbers", "Trees", "Fruits and Herbs", "Seasonal", "Garden Tools and Materials"]);
    expect(SHOP_CATEGORIES.filter(category => !category.parent)).toHaveLength(3);
  });
  it("localizes supplied categories without displaying legacy labels", () => {
    expect(categoryName("office-plants", "en")).toBe("Office Plants");
    expect(categoryName("rare-exotic-plants", "ar")).toBe("نباتات نادرة وغريبة");
    expect(categoryName("bougainvillea", "en")).toBe("Bougainvillea");
    expect(categoryName("bougainvillea", "ar")).toBe("الجهنمية");
    expect(SHOP_CATEGORIES.find(category => category.key === "bougainvillea")?.image).toBe("/media/categories/outdoor-plants");
    expect(categoryName("seasonal", "ar")).toBe("نباتات موسمية");
    expect(categoryName("office-plants", "ar")).toBe("نباتات المكاتب");
    expect(categoryName("Table Top Plants", "en")).toBe("All plants");
    expect(categoryName("Unknown", "ar", "تصنيف قديم")).toBe("جميع النباتات");
  });
  it("preserves useful root bookmarks without inferring new leaf assignments", () => {
    expect(canonicalCategory("Indoor Plants")).toBe("indoor");
    expect(canonicalCategory("Office Plants")).toBe("office-plants");
    expect(canonicalCategory("نباتات خارجية")).toBe("outdoor");
    expect(canonicalCategory("Table Tops")).toBe("Table Tops");
  });
  it("includes empty supplied categories and drops unsupported old categories", () => {
    const counts = orderedCategoryCounts({ indoor: 4, "office-plants": 4, "Garden Accessories": 2, Unknown: 7 });
    expect(counts).toHaveLength(14);
    expect(counts.find(row => row.category === "trees")?.count).toBe(0);
    expect(counts.find(row => row.category === "bougainvillea")?.count).toBe(0);
    expect(counts.find(row => row.category === "garden-materials")?.count).toBe(2);
    expect(counts.some(row => row.category === "Unknown")).toBe(false);
  });
});
