import { canonicalCategory } from "./shop-categories.js";
import { compareCategorizedProducts, type PublicCategoryFields } from "./category-hierarchy.js";
import { LOWER_LIGHT, matchesLight } from "./light-filter.js";

// Shared deterministic owner ordering for both the bootstrap builder and the storefront.
// Featured remains a separate merchandising choice. A product appears on at most one shelf.
export const SHELF_SIZE = 8;
export const DISCOVERY_SIZE = 4;
export const NOT_NEW_ARRIVALS = new Set(["garden-materials"]);
export const LOW_LIGHT = LOWER_LIGHT;
export const SHELF_IDS = ["featured", "new", "offers", "easy", "lowLight"] as const;
export type ShelfId = (typeof SHELF_IDS)[number];
const SHOW: Record<ShelfId, number> = { featured: SHELF_SIZE, new: SHELF_SIZE, offers: SHELF_SIZE, easy: DISCOVERY_SIZE, lowLight: DISCOVERY_SIZE };

export type ShelfProduct = PublicCategoryFields & {
  id: string; category: string; priceQar: number; compareAtPriceQar?: number | null; featured?: boolean | null;
  careLevel?: string | null; light?: string | null;
};

const isOffer = (product: ShelfProduct) => product.priceQar > 0 && product.compareAtPriceQar != null && product.compareAtPriceQar > product.priceQar;
const isPlant = (product: ShelfProduct) => !NOT_NEW_ARRIVALS.has(canonicalCategory(product.category));

/** Candidate pools use owner priority and placement order, not creation dates. */
export function shelfPools<T extends ShelfProduct>(products: T[], selection: T[] = products): Record<ShelfId, T[]> {
  const ordered = [...products].sort(compareCategorizedProducts);
  const fresh = [...selection].filter(isPlant).sort(compareCategorizedProducts);
  return {
    featured: ordered.filter(product => product.featured),
    new: fresh,
    offers: ordered.filter(isOffer),
    easy: ordered.filter(product => product.careLevel === "easy"),
    lowLight: ordered.filter(product => matchesLight(product.light, LOW_LIGHT)),
  };
}

/** A small, fast pseudo-random generator: the same seed always gives the same numbers. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** A whole number from a seed and a text, so each shelf (or product) gets its own sequence from one seed. */
export function mix(seed: number, text: string): number {
  let hash = (seed ^ 0x811c9dc5) >>> 0;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 16_777_619) >>> 0;
  return hash;
}

export function seededShuffle<T>(items: T[], seed: number): T[] {
  const random = seededRandom(seed);
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

/** Owner-ordered shelves. The seed is retained for call compatibility and photo variety elsewhere. */
export function pickShelves<T extends ShelfProduct>(pools: Record<ShelfId, T[]>, _seed: number, options: { offers?: boolean } = {}): Record<ShelfId, T[]> {
  const shown = new Set<string>();
  const result = {} as Record<ShelfId, T[]>;
  for (const id of SHELF_IDS) {
    if (id === "offers" && options.offers === false) { result[id] = []; continue; }
    const free = pools[id].filter((product) => !shown.has(product.id));
    const picked = free.slice(0, SHOW[id]);
    picked.forEach((product) => shown.add(product.id));
    result[id] = picked;
  }
  return result;
}
