import { PLACEMENT_FILTERS, SIZE_FILTERS, inSize, placementValues, sizeRange } from "../../lib/product-size.js";
import { lightOptions, matchesLight } from "../../lib/light-filter.js";
import { readPublicProducts, countPublicProducts, publicPlacements, publicIds, categoryOrderRows, publicLightRows, publicFilterRows, type PublicProductRecord, type ProductFilters, type PublicOrder } from "./public-product.repository.js";
import { productExcerpt } from "../../lib/product-excerpt.js";
import type { ProductDetail, ProductQuery, ProductSummary } from "./product.schemas.js";
import { searchPublishedProducts } from "./product-search-index.js";
import { canonicalCategory, categoryName, compareCategories, SHOP_CATEGORIES, ownerCategoryOrder } from "../../lib/shop-categories.js";

import { publicCategoryFields, orderCatalogueProducts, categoryDescendantSlugs } from "../../lib/category-hierarchy.js";
const PAGE_SIZE = 24;

function toSummary(
  product: PublicProductRecord,
  language: ProductQuery["lang"] = "en",
): ProductSummary {
  const media = product.media.map(({ sortOrder: _sortOrder, ...entry }) => entry);
  const [image] = media;
  const isArabic = language === "ar";

  return {
    id: product.id,
    slug: product.slug,
    name: isArabic && product.nameAr?.trim() ? product.nameAr : product.name,
    nameAr: product.nameAr,
    description: productExcerpt(isArabic && product.descriptionAr?.trim() ? product.descriptionAr : product.description),
    descriptionAr: product.descriptionAr ? productExcerpt(product.descriptionAr) : null,
    ...publicCategoryFields(product.categories),
    spaces: product.spaces?.map(entry => entry.space) ?? [],
    light: isArabic && product.lightAr?.trim() ? product.lightAr : product.light,
    lightAr: product.lightAr,
    priceQar: product.priceQar,
    compareAtPriceQar: product.compareAtPriceQar && product.priceQar > 0 && product.compareAtPriceQar > product.priceQar ? product.compareAtPriceQar : null,
    featured: product.featured,
    scientificName: product.scientificName,
    careLevel: product.careLevel,
    heightCm: product.heightCm,
    sizeNote: isArabic && product.sizeNoteAr?.trim() ? product.sizeNoteAr : product.sizeNote,
    sizeNoteAr: product.sizeNoteAr,
    potIncluded: product.potIncluded,
    handlingNote: isArabic && product.handlingNoteAr?.trim() ? product.handlingNoteAr : product.handlingNote,
    handlingNoteAr: product.handlingNoteAr,
    placement: product.placement,
    createdAt: product.createdAt.toISOString(),
    image: image ?? null,
    media,
  };
}

function toDetail(
  product: PublicProductRecord,
  language: ProductQuery["lang"] = "en",
): ProductDetail {
  return {
    ...toSummary(product, language),
    description: language === "ar" && product.descriptionAr?.trim() ? product.descriptionAr : product.description,
    descriptionAr: product.descriptionAr,
    watering: language === "ar" && product.wateringAr?.trim() ? product.wateringAr : product.watering,
    wateringAr: product.wateringAr,
    humidity: language === "ar" && product.humidityAr?.trim() ? product.humidityAr : product.humidity,
    humidityAr: product.humidityAr,
    soil: language === "ar" && product.soilAr?.trim() ? product.soilAr : product.soil,
    soilAr: product.soilAr,
    temperature: language === "ar" && product.temperatureAr?.trim() ? product.temperatureAr : product.temperature,
    temperatureAr: product.temperatureAr,
  };
}

export async function listProducts(query: ProductQuery): Promise<{
  items: ProductSummary[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}> {
  const range = query.size ? sizeRange(query.size) : undefined;
  const filters: ProductFilters = {
    space: query.space,
    categorySlugs: query.category ? categoryDescendantSlugs(canonicalCategory(query.category)) : undefined,
    placements: query.placement ? placementValues(query.placement) : undefined,
    minHeight: range?.gte, maxHeightExclusive: range?.lt,
    minPrice: query.minPrice, maxPrice: query.maxPrice,
    featured: query.featured ? true : undefined,
  };
  if (query.light) {
    const light = query.light;
    const values = await publicLightRows();
    filters.lights = [...new Set(values.flatMap(row => row.light && matchesLight(row.light, light) ? [row.light] : []))];
  }

  // Search: names, aliases, botanical names, categories and descriptions in both languages, ranked by how well
  // they match (see lib/product-search.ts). The other filters still apply on top.
  const hits = query.q ? await searchPublishedProducts(query.q) : null;
  if (hits) {
    if (hits.length === 0) return { items: [], page: query.page, pageSize: PAGE_SIZE, totalItems: 0, totalPages: 0 };
    filters.ids = hits.map(hit => hit.id);
  }
  // With a search, results come best match first unless the customer chose another order.
  const sort = query.sort ?? (hits ? "relevance" : "owner");

  if (sort === "owner") {
    const mixCategories = !query.category && query.scope !== "home";
    const [links, categories] = await Promise.all([
      publicPlacements(filters),
      mixCategories ? categoryOrderRows() : Promise.resolve([]),
    ]);
    const ordered = orderCatalogueProducts(links.map(row => ({ id: row.id, ...publicCategoryFields(row.categories) })), mixCategories, ownerCategoryOrder(categories));
    const pageIds = ordered.slice((query.page - 1) * PAGE_SIZE, query.page * PAGE_SIZE).map(row => row.id);
    const records = pageIds.length ? await readPublicProducts({ ids: pageIds }, "slug") : [];
    const byId = new Map(records.map(row => [row.id, row]));
    return { items: pageIds.flatMap(id => byId.get(id) ?? []).map(row => toSummary(row, query.lang)), page: query.page, pageSize: PAGE_SIZE, totalItems: ordered.length, totalPages: Math.ceil(ordered.length / PAGE_SIZE) };
  }

  if (hits && sort === "relevance") {
    const allowed = new Set((await publicIds(filters)).map((row) => row.id));
    const ranked = hits.filter((hit) => allowed.has(hit.id)).map((hit) => hit.id);
    const pageIds = ranked.slice((query.page - 1) * PAGE_SIZE, query.page * PAGE_SIZE);
    const records = pageIds.length
      ? await readPublicProducts({ ids: pageIds }, "slug")
      : [];
    const byId = new Map(records.map((record) => [record.id, record]));
    return {
      items: pageIds.flatMap((id) => byId.get(id) ?? []).map((product) => toSummary(product, query.lang)),
      page: query.page,
      pageSize: PAGE_SIZE,
      totalItems: ranked.length,
      totalPages: Math.ceil(ranked.length / PAGE_SIZE),
    };
  }

  const order: PublicOrder = sort === "price-asc" || sort === "price-desc" || sort === "featured" ? sort : sort === "name-asc" ? "name" : "newest";
  const [products, totalItems] = await Promise.all([
    readPublicProducts(filters, order, { offset: (query.page - 1) * PAGE_SIZE, limit: PAGE_SIZE }),
    countPublicProducts(filters),
  ]);

  return {
    items: products.map((product) => toSummary(product, query.lang)),
    page: query.page,
    pageSize: PAGE_SIZE,
    totalItems,
    totalPages: Math.ceil(totalItems / PAGE_SIZE),
  };
}

export async function listProductFilters(language: ProductQuery["lang"] = "en"): Promise<{
  totalProducts: number;
  categories: string[];
  lights: string[];
  categoryLabels: Record<string, string>;
  lightLabels: Record<string, string>;
  categoryCounts: Record<string, number>;
  categoryOrder: string[];
  placements: string[];
  sizes: string[];
}> {
  const records = await publicFilterRows();
  const products = records.map(row => ({ ...row, ...publicCategoryFields(row.categories) }));
  const categoryCounts: Record<string, number> = {};
  for (const product of products) for (const key of [product.category, product.categoryParent].filter(Boolean) as string[]) categoryCounts[key] = (categoryCounts[key] ?? 0) + 1;

  return {
    // In the shop's own order (lib/shop-categories.ts), named as customers see them.
    categories: SHOP_CATEGORIES.map(category => language === "ar" ? category.ar : category.en),
    totalProducts: products.length,
    ...lightOptions(products),
    // Arabic names, keyed by stored category (the storefront maps English names itself).
    categoryLabels: Object.fromEntries(SHOP_CATEGORIES.map(category => [category.key, category.ar])),
    categoryCounts,
    categoryOrder: ownerCategoryOrder(await categoryOrderRows()),
    // Only choices that would find something: "indoor" and "outdoor" (a plant for both counts for each).
    placements: PLACEMENT_FILTERS.filter((value) => products.some((product) => product.placement && placementValues(value).includes(product.placement))),
    sizes: SIZE_FILTERS.filter((value) => products.some((product) => product.heightCm != null && inSize(product.heightCm, value))),
  };
}

export async function findProductBySlug(
  slug: string,
  language: ProductQuery["lang"] = "en",
): Promise<ProductDetail | null> {
  const [product] = await readPublicProducts({ slug }, "slug", { offset: 0, limit: 1 });

  return product ? toDetail(product, language) : null;
}
