import { describe, expect, it } from "vitest";
import { pickShelves, seededShuffle, shelfPools, type ShelfProduct } from "../src/lib/home-shelves";

type P = ShelfProduct & { slug: string };
const plant = (index: number, extra: Partial<P> = {}): P => ({ id: `p${index}`, slug: `plant-${index}`, category: "Indoor Plants", priceQar: 100, ...extra });

// Newest first, as the homepage and the bootstrap pass them.
const newestFirst: P[] = [
  ...Array.from({ length: 6 }, (_, index) => plant(index, { category: "Garden Accessories" })),
  ...Array.from({ length: 40 }, (_, index) => plant(100 + index, {
    featured: index % 3 === 0,
    compareAtPriceQar: index % 5 === 0 ? 150 : null,
    careLevel: index % 2 === 0 ? "easy" : "moderate",
    light: index % 2 === 1 ? "Low to bright indirect" : "Bright indirect",
  })),
];
const pools = shelfPools(newestFirst);
const ids = (shelves: Record<string, P[]>) => Object.values(shelves).flat().map((item) => item.id);

describe("homepage shelves", () => {
  it("never shows a product twice, keeps garden accessories out of New Arrivals and fills each shelf", () => {
    for (const seed of [1, 2, 3, 99, 123456789]) {
      const shelves = pickShelves(pools, seed);
      expect(new Set(ids(shelves)).size).toBe(ids(shelves).length);
      expect(shelves.new.some((item) => item.category === "Garden Accessories")).toBe(false);
      expect(shelves.new).toHaveLength(8);
      expect(shelves.featured).toHaveLength(8);
      expect(shelves.easy).toHaveLength(4);
      expect(shelves.lowLight).toHaveLength(4);
      expect(shelves.featured.every((item) => item.featured)).toBe(true);
      expect(shelves.offers.every((item) => item.compareAtPriceQar! > item.priceQar)).toBe(true);
    }
  });

  it("keeps the same owner selection across seeds and input order", () => {
    const expected = ids(pickShelves(pools, 42));
    expect(ids(pickShelves(shelfPools([...newestFirst].reverse()), 7))).toEqual(expected);
    expect(ids(pickShelves(pools, 99))).toEqual(expected);
  });

  it("honours priority and sort order ahead of ID and excludes accessories", () => {
    const old = plant(999, { categoryPriority: true, categorySortOrder: 1 });
    const later = plant(998, { categoryPriority: true, categorySortOrder: 2 });
    const accessories = plant(997, { category: "Garden Accessories", categoryPriority: true, categorySortOrder: 0 });
    const picked = pickShelves(shelfPools([plant(1), later, accessories, old]), 7).new;
    expect(picked.map(item => item.id)).toEqual([old.id, later.id, "p1"]);
  });

  it("drops offers when ordering is off, and leaves the featured choice to the shop", () => {
    expect(pickShelves(pools, 5, { offers: false }).offers).toEqual([]);
    const onlyTwoFeatured = shelfPools(newestFirst.map((item, index) => ({ ...item, featured: index === 10 || index === 20 })));
    expect(pickShelves(onlyTwoFeatured, 5).featured.map((item) => item.id).sort()).toEqual(["p104", "p114"]);
  });

  it("shuffles without losing or inventing items", () => {
    const items = Array.from({ length: 20 }, (_, index) => index);
    expect([...seededShuffle(items, 3)].sort((a, b) => a - b)).toEqual(items);
  });
});
