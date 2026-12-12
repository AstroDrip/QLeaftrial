import { PLACEMENT_FILTERS, SIZE_FILTERS, inSize, placementValues, sizeRange } from "../../lib/product-size.js";
import { lightOptions, matchesLight } from "../../lib/light-filter.js";
import { prisma } from "../../lib/prisma.js";
import { productExcerpt } from "../../lib/product-excerpt.js";
import type { ProductDetail, ProductQuery, ProductSummary } from "./product.schemas.js";
import { searchPublishedProducts } from "./product-search-index.js";
import { canonicalCategory, categoryName, compareCategories, SHOP_CATEGORIES, ownerCategoryOrder } from "../../lib/shop-categories.js";

import { categorySelection, publicCategoryFields, orderCatalogueProducts, categoryDescendantSlugs, type CategoryRelation } from "../../lib/category-hierarchy.js";
const PAGE_SIZE = 24;

const publicProductSelection = {
  categories: categorySelection,
  spaces: { select: { space: true } },
  id: true,
  slug: true,
  name: true,
  nameAr: true,
  description: true,
  descriptionAr: true,
  category: true,
  categoryAr: true,
  light: true,
  lightAr: true,
  priceQar: true,
  compareAtPriceQar: true,
  featured: true,
  scientificName: true,
  watering: true,
  wateringAr: true,
  humidity: true,
  humidityAr: true,
  soil: true,
  soilAr: true,
  temperature: true,
  temperatureAr: true,
  careLevel: true,
  heightCm: true,
  sizeNote: true,
  sizeNoteAr: true,
  potIncluded: true,
  handlingNote: true,
  handlingNoteAr: true,
  placement: true,
  createdAt: true,
  media: {
    select: { url: true, altText: true, width: true, height: true, purpose: true, photoKey: true, catalogueCrop: true },
    orderBy: { sortOrder: "asc" as const },
  },
} as const;

type PublicProductRecord = {
  categories?: CategoryRelation[];
  spaces?: Array<{ space: string }>;
  id: string;
  slug: string;
  name: string;
  nameAr: string | null;
  description: string;
  descriptionAr: string | null;
  category: string;
  categoryAr: string | null;
  light: string | null;
  lightAr: string | null;
  priceQar: number;
  compareAtPriceQar: number | null;
  featured: boolean;
  scientificName: string | null;
  watering: string | null;
  wateringAr: string | null;
  humidity: string | null;
  humidityAr: string | null;
  soil: string | null;
  soilAr: string | null;
  temperature: string | null;
  temperatureAr: string | null;
  careLevel: string | null;
  heightCm: number | null;
  sizeNote: string | null;
  sizeNoteAr: string | null;
  potIncluded: boolean | null;
  handlingNote: string | null;
  handlingNoteAr: string | null;
  placement: string | null;
  createdAt: Date;
  media: Array<{
    url: string;
    altText: string;
    width: number | null;
    height: number | null;
    purpose: string | null;
    photoKey?: string | null;
    catalogueCrop?: string | null;
  }>;
};

type PublicProductWhere = {
  categories?: { some: { category: { slug: { in: string[] } } } };
  spaces?: { some: { space: string } };
  published: boolean;
  category?: string;
  light?: { in: string[] };
  placement?: { in: string[] };
  heightCm?: { gte?: number; lt?: number };
  priceQar?: { gte?: number; lte?: number };
  featured?: boolean;
  id?: { in: string[] };
};

type ProductRepository = {
  findMany(args: {
    where: PublicProductWhere;
    select: typeof publicProductSelection;
    orderBy: Array<
      | { name: "asc" }
      | { priceQar: "asc" | "desc" }
      | { slug: "asc" }
      | { createdAt: "desc" }
      | { featured: "desc" }
    >;
    skip: number;
    take: number;
  }): Promise<PublicProductRecord[]>;
  findFirst(args: {
    where: { slug: string; published: boolean };
    select: typeof publicProductSelection;
  }): Promise<PublicProductRecord | null>;
  count(args: { where: PublicProductWhere }): Promise<number>;
};

type ProductIdRepository = {
  findMany(args: { where: PublicProductWhere; select: { id: true } }): Promise<Array<{ id: string }>>;
};
const productIdRepository = prisma.product as unknown as ProductIdRepository;

// SQLite and PostgreSQL clients share this generated Product delegate shape,
// but TypeScript cannot call generic methods through their runtime union.
const productRepository = prisma.product as unknown as ProductRepository;

type ProductFilterRepository = {
  findMany(args: {
    where: { published: boolean };
    select: { category: true; categoryAr: true; light: true; lightAr: true; placement: true; heightCm: true };
  }): Promise<Array<{ category: string; categoryAr: string | null; light: string | null; lightAr: string | null; placement: string | null; heightCm: number | null }>>;
};

const productFilterRepository = prisma.product as unknown as ProductFilterRepository;

function toSummary(
  product: PublicProductRecord,
  language: ProductQuery["lang"] = "en",
): ProductSummary {
  const [image] = product.media;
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
    media: product.media,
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
    media: product.media,
  };
}

export async function listProducts(query: ProductQuery): Promise<{
  items: ProductSummary[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}> {
  const where: PublicProductWhere = {
    published: true,
    // Older names and the display name ("Tabletop Plants") lead to the stored category.
    ...(query.space ? { spaces: { some: { space: query.space } } } : {}),
    ...(query.category ? { categories: { some: { category: { slug: { in: categoryDescendantSlugs(canonicalCategory(query.category)) } } } } } : {}),
    ...(query.placement ? { placement: { in: placementValues(query.placement) } } : {}),
    ...(query.size ? { heightCm: sizeRange(query.size) } : {}),
    ...(query.minPrice !== undefined || query.maxPrice !== undefined
      ? { priceQar: { ...(query.minPrice !== undefined ? { gte: query.minPrice } : {}), ...(query.maxPrice !== undefined ? { lte: query.maxPrice } : {}) } }
      : {}),
    ...(query.featured ? { featured: true } : {}),
  };

  if (query.light) {
    const light = query.light;
    const values = await prisma.product.findMany({ where: { published: true }, select: { light: true } });
    where.light = { in: [...new Set(values.flatMap(row => row.light && matchesLight(row.light, light) ? [row.light] : []))] };
  }

  // Search: names, aliases, botanical names, categories and descriptions in both languages, ranked by how well
  // they match (see lib/product-search.ts). The other filters still apply on top.
  const hits = query.q ? await searchPublishedProducts(query.q) : null;
  if (hits) {
    if (hits.length === 0) return { items: [], page: query.page, pageSize: PAGE_SIZE, totalItems: 0, totalPages: 0 };
    where.id = { in: hits.map((hit) => hit.id) };
  }
  // With a search, results come best match first unless the customer chose another order.
  const sort = query.sort ?? (hits ? "relevance" : "owner");

  if (sort === "owner") {
    const mixCategories = !query.category && query.scope !== "home";
    const [links, categories] = await Promise.all([
      prisma.product.findMany({ where, select: { id: true, categories: categorySelection } }),
      mixCategories ? prisma.category.findMany({ select: { slug: true, sortOrder: true } }) : Promise.resolve([]),
    ]);
    const ordered = orderCatalogueProducts(links.map(row => ({ id: row.id, ...publicCategoryFields(row.categories) })), mixCategories, ownerCategoryOrder(categories));
    const pageIds = ordered.slice((query.page - 1) * PAGE_SIZE, query.page * PAGE_SIZE).map(row => row.id);
    const records = pageIds.length ? await productRepository.findMany({ where: { published: true, id: { in: pageIds } }, select: publicProductSelection, orderBy: [{ slug: "asc" }], skip: 0, take: PAGE_SIZE }) : [];
    const byId = new Map(records.map(row => [row.id, row]));
    return { items: pageIds.flatMap(id => byId.get(id) ?? []).map(row => toSummary(row, query.lang)), page: query.page, pageSize: PAGE_SIZE, totalItems: ordered.length, totalPages: Math.ceil(ordered.length / PAGE_SIZE) };
  }

  if (hits && sort === "relevance") {
    const allowed = new Set((await productIdRepository.findMany({ where, select: { id: true } })).map((row) => row.id));
    const ranked = hits.filter((hit) => allowed.has(hit.id)).map((hit) => hit.id);
    const pageIds = ranked.slice((query.page - 1) * PAGE_SIZE, query.page * PAGE_SIZE);
    const records = pageIds.length
      ? await productRepository.findMany({ where: { published: true, id: { in: pageIds } }, select: publicProductSelection, orderBy: [{ slug: "asc" }], skip: 0, take: PAGE_SIZE })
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

  const orderBy: Parameters<ProductRepository["findMany"]>[0]["orderBy"] =
    sort === "price-asc"
    ? [{ priceQar: "asc" }, { slug: "asc" }]
    : sort === "price-desc"
      ? [{ priceQar: "desc" }, { slug: "asc" }]
      : sort === "featured"
        ? [{ featured: "desc" }, { createdAt: "desc" }, { slug: "asc" }]
        : sort === "name-asc"
          ? [{ name: "asc" }, { slug: "asc" }]
          : [{ createdAt: "desc" }, { slug: "asc" }];

  const [products, totalItems] = await Promise.all([
    productRepository.findMany({
      where,
      select: publicProductSelection,
      orderBy,
      skip: (query.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    productRepository.count({ where }),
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
  const records = await prisma.product.findMany({
    where: { published: true },
    select: { categories: categorySelection, light: true, lightAr: true, placement: true, heightCm: true },
  });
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
    categoryOrder: ownerCategoryOrder(await prisma.category.findMany({ select: { slug: true, sortOrder: true } })),
    // Only choices that would find something: "indoor" and "outdoor" (a plant for both counts for each).
    placements: PLACEMENT_FILTERS.filter((value) => products.some((product) => product.placement && placementValues(value).includes(product.placement))),
    sizes: SIZE_FILTERS.filter((value) => products.some((product) => product.heightCm != null && inSize(product.heightCm, value))),
  };
}

export async function findProductBySlug(
  slug: string,
  language: ProductQuery["lang"] = "en",
): Promise<ProductDetail | null> {
  const product = await productRepository.findFirst({
    where: { slug, published: true },
    select: publicProductSelection,
  });

  return product ? toDetail(product, language) : null;
}
