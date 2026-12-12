import type { SiteLanguage } from "../../content/locales";
import type { CatalogueMedia, CatalogueProduct } from "./catalogue-types";
import type { ProductDetail, ProductListParams, ProductListResponse, ProductMedia, ProductSummary } from "./product-types";
import { searchProducts } from "./search";
import { canonicalCategory } from "./shop-categories";
import { orderCatalogueProducts, categoryDescendantSlugs } from "../../../../api/src/lib/category-hierarchy";
import { inSize, placementValues } from "./product-size";
import { matchesLight } from "../../../../api/src/lib/light-filter";
import { productExcerpt } from "../../../../api/src/lib/product-excerpt";

// Answers a product-list query from the saved catalogue the same way the API would (same filters, search
// fields, sort orders and page size), so switching from saved to live data never reshuffles the page.

export const PAGE_SIZE = 24;

function mediaToSummary(medium: CatalogueMedia | null): ProductMedia | null {
  if (!medium) return null;
  return {
    url: medium.url,
    altText: medium.altText,
    width: medium.width,
    height: medium.height,
    purpose: medium.purpose === "catalog" || medium.purpose === "detail" ? medium.purpose : undefined,
    photoKey: medium.photoKey,
    catalogueCrop: medium.catalogueCrop ?? null,
  };
}

export function catalogueProductToDetail(product: CatalogueProduct): ProductDetail {
  const summary = catalogueProductToSummary(product, "en");
  const { description, descriptionAr, watering, wateringAr, humidity, humidityAr, soil, soilAr, temperature, temperatureAr } = product;
  return {
    ...summary, description, descriptionAr, watering, wateringAr, humidity, humidityAr,
    soil, soilAr, temperature, temperatureAr, media: summary.media ?? [],
  };
}

export function catalogueProductToSummary(product: CatalogueProduct, language: SiteLanguage): ProductSummary {
  const arabic = language === "ar";
  return {
    id: product.id,
    slug: product.slug,
    name: arabic && product.nameAr?.trim() ? product.nameAr : product.name,
    nameAr: product.nameAr,
    description: productExcerpt(arabic && product.descriptionAr?.trim() ? product.descriptionAr : product.description),
    descriptionAr: product.descriptionAr ? productExcerpt(product.descriptionAr) : null,
    category: product.categorySortOrder === undefined ? "" : product.category,
    categoryParent: product.categorySortOrder === undefined ? null : product.categoryParent,
    categoryPriority: product.categoryPriority,
    categorySortOrder: product.categorySortOrder,
    categoryAr: product.categoryAr,
    spaces: product.spaces ?? [],
    light: arabic && product.lightAr?.trim() ? product.lightAr : product.light,
    lightAr: product.lightAr,
    priceQar: product.priceQar,
    compareAtPriceQar: product.compareAtPriceQar ?? null,
    featured: product.featured ?? false,
    scientificName: product.scientificName ?? null,
    careLevel: product.careLevel ?? null,
    heightCm: product.heightCm ?? null,
    sizeNote: (arabic && product.sizeNoteAr?.trim() ? product.sizeNoteAr : product.sizeNote) ?? null,
    sizeNoteAr: product.sizeNoteAr ?? null,
    potIncluded: product.potIncluded ?? null,
    handlingNote: (arabic && product.handlingNoteAr?.trim() ? product.handlingNoteAr : product.handlingNote) ?? null,
    handlingNoteAr: product.handlingNoteAr ?? null,
    placement: product.placement ?? null,
    createdAt: product.createdAt,
    image: mediaToSummary(product.image),
    media: product.media.map(mediaToSummary).filter((value): value is ProductMedia => Boolean(value)),
  };
}

// With a search, products in best-match order (the API's ranking); without one, all of them.
function searchCatalogue(products: CatalogueProduct[], query: string | undefined): CatalogueProduct[] {
  if (!query?.trim()) return products;
  const byId = new Map(products.map((product) => [product.id, product]));
  return searchProducts(products.map(product => product.categorySortOrder === undefined ? { ...product, category: "", categoryAr: null } : product), query).flatMap((hit) => byId.get(hit.id) ?? []);
}

export function filterCatalogue(products: CatalogueProduct[], params: ProductListParams): CatalogueProduct[] {
  return searchCatalogue(products, params.q).filter((product) => {
    if (params.space && !product.spaces?.includes(params.space)) return false;
    if (params.category && (product.categorySortOrder === undefined || !categoryDescendantSlugs(canonicalCategory(params.category)).includes(product.category))) return false;
    if (params.light && !matchesLight(product.light, params.light)) return false;
    if (params.placement && !(product.placement && placementValues(params.placement).includes(product.placement))) return false;
    if (params.size && !(product.heightCm != null && inSize(product.heightCm, params.size))) return false;
    if (params.featured && !product.featured) return false;
    if (params.minPrice !== undefined && product.priceQar < params.minPrice) return false;
    if (params.maxPrice !== undefined && product.priceQar > params.maxPrice) return false;
    return true;
  });
}

export function sortCatalogue(products: CatalogueProduct[], sort: ProductListParams["sort"], mixCategories = false, categoryOrder?: readonly string[]): CatalogueProduct[] {
  // Best match: filterCatalogue already returns search results in ranked order.
  if (sort === "relevance") return products;
  if (!sort || sort === "owner") return orderCatalogueProducts(products, mixCategories, categoryOrder);
  return [...products].sort((a, b) => {
    if (sort === "price-asc") return a.priceQar - b.priceQar || a.slug.localeCompare(b.slug);
    if (sort === "price-desc") return b.priceQar - a.priceQar || a.slug.localeCompare(b.slug);
    if (sort === "newest") return (b.createdAt ?? "").localeCompare(a.createdAt ?? "") || a.slug.localeCompare(b.slug);
    if (sort === "featured") return Number(Boolean(b.featured)) - Number(Boolean(a.featured)) || (b.createdAt ?? "").localeCompare(a.createdAt ?? "") || a.slug.localeCompare(b.slug);
    return a.name.localeCompare(b.name) || a.slug.localeCompare(b.slug); // name-asc
  });
}

export function catalogueListResponse(products: CatalogueProduct[], params: ProductListParams, categoryOrder?: readonly string[]): ProductListResponse {
  const sort = params.sort ?? (params.q?.trim() ? "relevance" : undefined);
  const sorted = sortCatalogue(filterCatalogue(products, params), sort, !params.category && params.scope !== "home", categoryOrder);
  const totalItems = sorted.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  const page = Math.min(Math.max(params.page ?? 1, 1), totalPages);
  return {
    items: sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((product) => catalogueProductToSummary(product, params.lang ?? "en")),
    page,
    pageSize: PAGE_SIZE,
    totalItems,
    totalPages,
  };
}
