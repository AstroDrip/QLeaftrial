import { pickShelves, shelfPools } from "./home-shelves.js";
import { catalogueSizePhotos } from "./product-photos.js";
import { productExcerpt } from "./product-excerpt.js";

// The homepage bootstrap: a small, customer-safe cut of the public catalogue that ships inside the storefront's
// own HTML, so a first-time visitor sees categories and products without waiting for any request. It is built by
// the same pure function at build time (from the database) and for the committed fallback (from the public
// catalogue), and read by the homepage in the browser. Display only: checkout always re-reads prices and publication.
export type BootstrapMedia = { url: string; altText: string; width: number | null; height: number | null; purpose: string | null; sortOrder: number; catalogueCrop?: string | null; photoKey?: string | null };

export type BootstrapSourceProduct = {
  description?: string; descriptionAr?: string | null; placement?: string | null; spaces?: string[];
  id: string; slug: string; name: string; nameAr: string | null; category: string; categoryAr: string | null;
  categoryParent?: string | null; categoryPriority?: boolean; categorySortOrder?: number;
  light: string | null; lightAr: string | null; priceQar: number; compareAtPriceQar?: number | null;
  featured?: boolean; careLevel?: string | null; heightCm?: number | null; createdAt?: string;
  image: BootstrapMedia | null;
  /** All of the product's media rows; the bootstrap keeps only the card size of up to three distinct photographs. */
  media?: BootstrapMedia[];
};

export type BootstrapProduct = BootstrapSourceProduct & { description: string; descriptionAr: string | null; media: BootstrapMedia[] };

export type HomeBootstrap = {
  /** Same version string as the catalogue it was cut from; a newer catalogue always replaces it. */
  version: string;
  generatedAt: string;
  /** Number of published products in the whole catalogue (the list below is only the homepage's share). */
  productCount: number;
  /** Published products per category, for the category rail. */
  categoryCounts: Record<string, number>;
  categoryOrder?: string[];
  categoryLabelsAr: Record<string, string>;
  products: BootstrapProduct[];
};

export function buildHomeBootstrap(catalogue: { version: string; generatedAt: string; categoryOrder?: string[]; products: BootstrapSourceProduct[] }): HomeBootstrap {
  // Only the actual deterministic shelf selections, including the ordering-disabled variant.
  const chosen = new Map<string, BootstrapSourceProduct>();
  const pools = shelfPools(catalogue.products);
  for (const offers of [true, false]) {
    for (const shelf of Object.values(pickShelves(pools, 0, { offers }))) for (const product of shelf) chosen.set(product.id, product);
  }

  const categoryCounts: Record<string, number> = {};
  const categoryLabelsAr: Record<string, string> = {};
  for (const product of catalogue.products) {
    for (const key of [product.category, product.categoryParent].filter(Boolean) as string[]) categoryCounts[key] = (categoryCounts[key] ?? 0) + 1;
    if (product.categoryAr?.trim() && !categoryLabelsAr[product.category]) categoryLabelsAr[product.category] = product.categoryAr;
  }

  return {
    version: catalogue.version,
    generatedAt: catalogue.generatedAt,
    productCount: catalogue.products.length,
    categoryCounts,
    categoryOrder: catalogue.categoryOrder,
    categoryLabelsAr,
    products: [...chosen.values()].map((product) => ({
      id: product.id, slug: product.slug, name: product.name, nameAr: product.nameAr,
      category: product.category, categoryAr: product.categoryAr, light: product.light, lightAr: product.lightAr,
      categoryParent: product.categoryParent, categoryPriority: product.categoryPriority, categorySortOrder: product.categorySortOrder,
      priceQar: product.priceQar, compareAtPriceQar: product.compareAtPriceQar ?? null,
      featured: Boolean(product.featured), careLevel: product.careLevel ?? null, heightCm: product.heightCm ?? null,
      createdAt: product.createdAt,
      image: product.image,
      // Cards change photographs before the API answers too: the card-size file of each distinct photograph.
      description: productExcerpt(product.description), descriptionAr: product.descriptionAr ? productExcerpt(product.descriptionAr) : null,
      placement: product.placement ?? null, spaces: product.spaces ?? [],
      media: catalogueSizePhotos(product.media?.length ? product.media : product.image ? [product.image] : []),
    })),
  };
}

/** True for a bootstrap that can be shown: a version, at least one product, and the fields a card needs. */
export function isHomeBootstrap(value: unknown): value is HomeBootstrap {
  if (!value || typeof value !== "object") return false;
  const bootstrap = value as Partial<HomeBootstrap>;
  return typeof bootstrap.version === "string" && Boolean(bootstrap.version) && !Number.isNaN(Date.parse(bootstrap.version)) &&
    Boolean(bootstrap.categoryCounts) && typeof bootstrap.categoryCounts === "object" &&
    Array.isArray(bootstrap.products) && bootstrap.products.length > 0 &&
    bootstrap.products.every((product) => Boolean(product) && typeof product.id === "string" && Boolean(product.id) &&
      typeof product.slug === "string" && Boolean(product.slug) && typeof product.name === "string" && Boolean(product.name) &&
      typeof product.priceQar === "number" && Number.isFinite(product.priceQar) && typeof product.category === "string");
}
