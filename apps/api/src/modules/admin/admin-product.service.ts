import { CATEGORY_TREE, categoryDescendantSlugs, isAssignableCategory } from "../../lib/category-hierarchy.js";
import { ensureCategories } from "../../lib/category-reconciliation.js";
import { prisma } from "../../lib/prisma.js";
import type { Prisma } from "../../../generated/sqlite/index.js";
import { managementAuditRow, type Actor } from "./audit.js";
import { z } from "zod";
import { containsText, pageOf, pageQuerySchema, skipFor } from "../../lib/paging.js";
import { ApiError } from "../../middleware/error-handler.js";
import type { CreateAdminProductInput, ReplaceProductImagesInput, UpdateAdminProductInput } from "./admin-product.schemas.js";
import { removeStoredProductImage, storagePathFromPublicUrl, storeProductImage } from "./product-image-storage.js";
import { finalizeProductImages, removeProductImagePaths } from "./product-upload.service.js";
import { referencedPaths } from "./product-storage-sweep.js";
import { MEDIA_SELECTION, photosFromMedia, type AdminPhoto, type MediaRecord } from "./admin-product-photos.service.js";
import { randomUUID } from "node:crypto";
import { newProductIdentity, capitalizeProductName } from "../../lib/product-identity.js";
import type { CatalogueCrop } from "../../lib/photo-framing.js";
import { MAX_PRODUCT_PHOTOS } from "../../lib/product-photos.js";

const adminProductSelection = {
  categories: { select: { ownerPriority: true, sortOrder: true, category: { select: { slug: true } } } },
  id: true,
  slug: true,
  sku: true,
  createdAt: true,
  name: true,
  nameAr: true,
  description: true,
  descriptionAr: true,
  category: true,
  categoryAr: true,
  light: true,
  lightAr: true,
  priceQar: true,
  costPrice: true,
  published: true,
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
  needsReview: true,
  reviewNote: true,
  searchAliases: true,
  // Every file of the product's photographs (at most three photographs of two sizes; extra room for older data).
  media: {
    select: MEDIA_SELECTION,
    orderBy: { sortOrder: "asc" },
    take: 12,
  },
} as const;

type AdminProductRecord = {
  categories?: Array<{ category: { slug: string }; ownerPriority: boolean; sortOrder: number }>;
  id: string;
  slug: string;
  sku: string;
  createdAt: Date;
  name: string;
  nameAr: string | null;
  description: string;
  descriptionAr: string | null;
  category: string;
  categoryAr: string | null;
  light: string | null;
  lightAr: string | null;
  priceQar: number;
  costPrice: number;
  published: boolean;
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
  needsReview: boolean;
  reviewNote: string | null;
  searchAliases: string | null;
  media: MediaRecord[];
};

export type AdminProduct = {
  assignedCategory: string | null;
  categorySortOrder: number | null;
  categoryOwnerPriority: boolean | null;
  id: string;
  slug: string;
  sku: string;
  createdAt: Date;
  name: string;
  nameAr: string | null;
  description: string;
  descriptionAr: string | null;
  category: string;
  categoryAr: string | null;
  light: string | null;
  lightAr: string | null;
  priceQar: number;
  costPrice: number;
  image: { url: string; altText: string } | null;
  /** The product's photographs, main one first (at most three). */
  photos: AdminPhoto[];
  /** How many more photographs the product can take before it has the full three. */
  photosMissing: number;
  published: boolean;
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
  needsReview: boolean;
  reviewNote: string | null;
  searchAliases: string | null;
};

type AdminProductRepository = {
  findMany(args: {
    select: typeof adminProductSelection;
    orderBy: { name: "asc" };
  }): Promise<AdminProductRecord[]>;
};

type AdminProductCreateRepository = {
  create(args: {
    data: {
      slug: string;
      sku: string;
      name: string;
      nameAr?: string;
      description: string;
      descriptionAr?: string;
      category: string;
      categoryAr?: string;
      light?: string;
      lightAr?: string;
      priceQar: number;
      costPrice: number;
      published: boolean;
      compareAtPriceQar?: number | null;
      featured?: boolean;
      scientificName?: string | null;
      watering?: string | null;
      wateringAr?: string | null;
      humidity?: string | null;
      humidityAr?: string | null;
      soil?: string | null;
      soilAr?: string | null;
      temperature?: string | null;
      temperatureAr?: string | null;
      careLevel?: string | null;
      heightCm?: number | null;
      sizeNote?: string | null;
      sizeNoteAr?: string | null;
      potIncluded?: boolean | null;
      handlingNote?: string | null;
      handlingNoteAr?: string | null;
      placement?: string | null;
      needsReview?: boolean;
      reviewNote?: string | null;
      searchAliases?: string | null;
      media: { create: Array<{
        url: string;
        altText: string;
        sortOrder: number;
        width?: number;
        height?: number;
        purpose?: string;
      }> };
    };
    select: typeof adminProductSelection;
  }): Promise<AdminProductRecord>;
};

type ProductUpdateData = {
  priceQar?: number;
  costPrice?: number;
  published?: boolean;
  name?: string;
  description?: string;
  category?: string;
  light?: string | null;
  nameAr?: string;
  descriptionAr?: string;
  categoryAr?: string;
  lightAr?: string;
  compareAtPriceQar?: number | null;
  featured?: boolean;
  scientificName?: string | null;
  watering?: string | null;
  wateringAr?: string | null;
  humidity?: string | null;
  humidityAr?: string | null;
  soil?: string | null;
  soilAr?: string | null;
  temperature?: string | null;
  temperatureAr?: string | null;
  careLevel?: string | null;
  heightCm?: number | null;
  sizeNote?: string | null;
  sizeNoteAr?: string | null;
  potIncluded?: boolean | null;
  handlingNote?: string | null;
  handlingNoteAr?: string | null;
  placement?: string | null;
  needsReview?: boolean;
  reviewNote?: string | null;
  searchAliases?: string | null;
};

type TransactionClient = {
  adminAuditLog: { create(args: { data: ReturnType<typeof managementAuditRow> }): Promise<unknown> };
  product: {
    findUnique(args: {
      where: { id: string };
      select: typeof adminProductSelection;
    }): Promise<AdminProductRecord | null>;
    update(args: {
      where: { id: string };
      data: ProductUpdateData;
      select: typeof adminProductSelection;
    }): Promise<AdminProductRecord>;
  };

};

type TransactionDatabase = {
  $transaction<T>(operation: (transaction: TransactionClient) => Promise<T>): Promise<T>;
};

const productRepository = prisma.product as unknown as AdminProductRepository;
const transactionDatabase = prisma as unknown as TransactionDatabase;

function toAdminProduct(product: AdminProductRecord): AdminProduct {
  const photos = photosFromMedia(product.media);
  return {
    id: product.id,
    slug: product.slug,
    sku: product.sku,
    createdAt: product.createdAt,
    name: product.name,
    nameAr: product.nameAr,
    description: product.description,
    descriptionAr: product.descriptionAr,
    category: product.category,
    assignedCategory: product.categories?.[0]?.category.slug ?? null,
    categorySortOrder: product.categories?.[0]?.sortOrder ?? null,
    categoryOwnerPriority: product.categories?.[0]?.ownerPriority ?? null,
    categoryAr: product.categoryAr,
    light: product.light,
    lightAr: product.lightAr,
    priceQar: product.priceQar,
    costPrice: product.costPrice,
    image: product.media[0] ? { url: product.media[0].url, altText: product.media[0].altText } : null,
    photos,
    photosMissing: Math.max(0, MAX_PRODUCT_PHOTOS - photos.length),
    published: product.published,
    compareAtPriceQar: product.compareAtPriceQar,
    featured: product.featured,
    scientificName: product.scientificName,
    watering: product.watering,
    wateringAr: product.wateringAr,
    humidity: product.humidity,
    humidityAr: product.humidityAr,
    soil: product.soil,
    soilAr: product.soilAr,
    temperature: product.temperature,
    temperatureAr: product.temperatureAr,
    careLevel: product.careLevel,
    heightCm: product.heightCm,
    sizeNote: product.sizeNote,
    sizeNoteAr: product.sizeNoteAr,
    potIncluded: product.potIncluded,
    handlingNote: product.handlingNote,
    handlingNoteAr: product.handlingNoteAr,
    placement: product.placement,
    needsReview: product.needsReview,
    reviewNote: product.reviewNote,
    searchAliases: product.searchAliases,
  };
}

// A product priced 0 QAR may be published (the owner's choice, 2026-11-18): customers see "Price coming soon" and
// cannot order it (orders only accept products priced above 0). A "was" price only makes sense above a real price.
function assertSellable(state: { published: boolean; priceQar: number; compareAtPriceQar: number | null | undefined }): void {
  if (state.compareAtPriceQar != null && (state.priceQar <= 0 || state.compareAtPriceQar <= state.priceQar)) {
    throw new ApiError(400, "INVALID_COMPARE_AT_PRICE", "The original price must be higher than the current price");
  }
}

export async function listAdminProducts(): Promise<AdminProduct[]> {
  const products = await productRepository.findMany({
    select: adminProductSelection,
    orderBy: { name: "asc" },
  });
  return products.map(toAdminProduct);
}

export const adminProductPageSchema = pageQuerySchema.extend({
  view: z.enum(["all", "drafts", "review", "featured", "unpriced", "no-photo", "uncategorized", "missing-arabic"]).default("all"),
  sort: z.enum(["name", "newest", "price-asc", "price-desc"]).default("name"),
  category: z.string().refine(value => value === "uncategorized" || CATEGORY_TREE.some(c => c.slug === value)).optional(),
  publication: z.enum(["published", "unpublished"]).optional(),
  photo: z.enum(["missing", "present"]).optional(),
  priceMode: z.enum(["unset", "candidates", "range"]).optional(),
  priceMin: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(0).max(2147483647)).optional(),
  priceMax: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(0).max(2147483647)).optional(),
  review: z.literal("required").optional(),
  featured: z.literal("true").optional(),
  arabic: z.enum(["missing-any", "missing-name", "missing-description"]).optional(),
}).superRefine((value, ctx) => {
  if ((value.priceMin !== undefined || value.priceMax !== undefined) && value.priceMode !== "range") ctx.addIssue({ code: "custom", message: "Price bounds require range mode" });
  if (value.priceMin !== undefined && value.priceMax !== undefined && value.priceMin > value.priceMax) ctx.addIssue({ code: "custom", message: "Minimum price exceeds maximum" });
});

const VIEWS = {
  all: {},
  drafts: { published: false },
  review: { needsReview: true },
  featured: { featured: true },
  unpriced: { priceQar: { lte: 0 } },
  "no-photo": { media: { none: {} } },
  uncategorized: { categories: { none: {} } },
  "missing-arabic": { OR: [{ nameAr: null }, { nameAr: "" }, { descriptionAr: null }, { descriptionAr: "" }] },
} as const;

/** One page of products for the admin list, with the count of every view for the tabs. */
export async function listAdminProductsPage(query: z.infer<typeof adminProductPageSchema>) {
  const db = prisma as any;
  // Prisma has no portable TRIM predicate. Fetch only whitespace-only exceptions;
  // null and empty strings remain in the normal database predicates below.
  const whitespace = " \t\n\r\v\f\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff";
  const blankRows = await prisma.$queryRaw<Array<{ id: string; nameAr: string | null; descriptionAr: string | null }>>`
    SELECT "id", "nameAr", "descriptionAr" FROM "Product"
    WHERE ("nameAr" IS NOT NULL AND "nameAr" <> '' AND trim("nameAr", ${whitespace}) = '')
       OR ("descriptionAr" IS NOT NULL AND "descriptionAr" <> '' AND trim("descriptionAr", ${whitespace}) = '')`;
  const blankNames = blankRows.filter(row => row.nameAr !== null && !row.nameAr.trim()).map(row => row.id);
  const blankDescriptions = blankRows.filter(row => row.descriptionAr !== null && !row.descriptionAr.trim()).map(row => row.id);
  const search = query.q ? { OR: [{ name: containsText(query.q) }, { nameAr: containsText(query.q) }, { scientificName: containsText(query.q) }, { slug: containsText(query.q) }, { sku: containsText(query.q) }, { searchAliases: containsText(query.q) }] } : {};
  const missingName = { OR: [{ nameAr: null }, { nameAr: "" }, { id: { in: blankNames } }] };
  const missingDescription = { OR: [{ descriptionAr: null }, { descriptionAr: "" }, { id: { in: blankDescriptions } }] };
  const viewPredicate = (view: keyof typeof VIEWS) => view === "missing-arabic" ? { OR: [missingName, missingDescription] } : VIEWS[view];
  const whereFor = (view: keyof typeof VIEWS) => ({ AND: [viewPredicate(view), search] });
  const filters: object[] = [viewPredicate(query.view), search];
  if (query.category) filters.push(query.category === "uncategorized" ? { categories: { none: {} } } : { categories: { some: { category: { slug: { in: categoryDescendantSlugs(query.category) } } } } });
  if (query.publication) filters.push({ published: query.publication === "published" });
  if (query.photo) filters.push({ media: query.photo === "missing" ? { none: {} } : { some: {} } });
  if (query.priceMode === "unset") filters.push({ priceQar: { lte: 0 } });
  if (query.priceMode === "candidates") filters.push({ priceQar: { in: [10, 99] } });
  if (query.priceMode === "range") filters.push({ priceQar: { ...(query.priceMin !== undefined ? { gte: query.priceMin } : {}), ...(query.priceMax !== undefined ? { lte: query.priceMax } : {}) } });
  if (query.review) filters.push({ needsReview: true });
  if (query.featured) filters.push({ featured: true });
  if (query.arabic) filters.push(query.arabic === "missing-name" ? missingName : query.arabic === "missing-description" ? missingDescription : { OR: [missingName, missingDescription] });
  const where = { AND: filters };
  const orderBy = {
    name: [{ name: "asc" }, { id: "asc" }],
    newest: [{ createdAt: "desc" }, { name: "asc" }, { id: "asc" }],
    "price-asc": [{ priceQar: "asc" }, { name: "asc" }, { id: "asc" }],
    "price-desc": [{ priceQar: "desc" }, { name: "asc" }, { id: "asc" }],
  }[query.sort];
  const views = Object.keys(VIEWS) as Array<keyof typeof VIEWS>;
  const [items, totalItems, ...viewCounts] = await Promise.all([
    db.product.findMany({ where, select: adminProductSelection, orderBy, skip: skipFor(query.page, query.pageSize), take: query.pageSize }),
    db.product.count({ where }),
    ...views.map((view) => db.product.count({ where: whereFor(view) })),
  ]);
  return { ...pageOf((items as AdminProductRecord[]).map(toAdminProduct), query.page, query.pageSize, totalItems), counts: Object.fromEntries(views.map((view, index) => [view, viewCounts[index]])) };
}

/** One product as admin sees it (after a photo change, for example). */
export async function getAdminProduct(id: string): Promise<AdminProduct> {
  const product = await (prisma.product as unknown as { findUnique(args: unknown): Promise<AdminProductRecord | null> }).findUnique({ where: { id }, select: adminProductSelection });
  if (!product) throw new ApiError(404, "PRODUCT_NOT_FOUND", "Product not found");
  return toAdminProduct(product);
}

export async function updateAdminProduct(
  id: string,
  input: UpdateAdminProductInput,
  actor: Actor = { id: null, name: "Admin" },
): Promise<AdminProduct> {
  return transactionDatabase.$transaction(async (transaction) => {
    const existing = await transaction.product.findUnique({
      where: { id },
      select: adminProductSelection,
    });
    if (!existing) {
      throw new ApiError(404, "PRODUCT_NOT_FOUND", "Product not found");
    }

    const requested = { ...input, ...(input.name !== undefined ? { name: capitalizeProductName(input.name) } : {}) };
    const productFields = Object.fromEntries(
      Object.entries(requested).filter(([, value]) => value !== undefined),
    ) as ProductUpdateData;
    assertSellable({
      published: productFields.published ?? existing.published,
      priceQar: productFields.priceQar ?? existing.priceQar,
      compareAtPriceQar: productFields.compareAtPriceQar !== undefined ? productFields.compareAtPriceQar : existing.compareAtPriceQar,
    });

    const product = Object.keys(productFields).length === 0
      ? existing
      : await transaction.product.update({
          where: { id },
          data: productFields,
          select: adminProductSelection,
        });

    const fields = Object.keys(productFields).filter(key => !Object.is(existing[key as keyof AdminProductRecord], product[key as keyof AdminProductRecord]));
    if (fields.length) await transaction.adminAuditLog.create({ data: managementAuditRow(actor, "product.update", {
      productId: id, slug: product.slug, fields,
      ...(fields.includes("priceQar") ? { priceQar: { from: existing.priceQar, to: product.priceQar } } : {}),
      ...(fields.includes("published") ? { published: { from: existing.published, to: product.published } } : {}),
    }) });
    return toAdminProduct(product);
  });
}

type MediaRow = {
  url: string;
  altText: string;
  sortOrder: number;
  width?: number;
  height?: number;
  purpose?: string;
  photoKey?: string;
  contentHash?: string;
  catalogueCrop?: string;
};

// Catalogue variant first, so list views (which take the first image) get the small one.
function mediaRows(
  finalizedImages: Awaited<ReturnType<typeof finalizeProductImages>>,
  legacyImage: { url: string } | undefined,
  altText: string | undefined,
  contentHash?: string,
  crop?: CatalogueCrop,
): MediaRow[] {
  if (!altText || (!finalizedImages.length && !legacyImage)) return [];
  // One photograph: both of its files share a key.
  const photo = { photoKey: randomUUID(), ...(contentHash ? { contentHash } : {}), ...(crop ? { catalogueCrop: JSON.stringify(crop) } : {}) };
  if (finalizedImages.length === 0) return [{ url: legacyImage!.url, altText, sortOrder: 0, ...photo }];
  return [...finalizedImages]
    .sort((left, right) => left.purpose === "catalog" ? -1 : right.purpose === "catalog" ? 1 : 0)
    .map((image, sortOrder) => ({
      url: image.url,
      altText,
      sortOrder,
      width: image.width,
      height: image.height,
      purpose: image.purpose,
      ...photo,
    }));
}

export async function createAdminProduct(input: CreateAdminProductInput, actor: Actor = { id: null, name: "Admin" }): Promise<AdminProduct> {
  // A product without a confirmed price (0 QAR) is kept as an unpublished draft instead of being refused; it can be
  // published once it has a price.
  const generated = newProductIdentity(input.name);
  const slug = input.slug ?? generated.slug;
  const sku = input.sku ?? generated.sku;
  const name = capitalizeProductName(input.name);
  const published = input.priceQar > 0;
  assertSellable({ published, priceQar: input.priceQar, compareAtPriceQar: input.compareAtPriceQar });
  const usesPostgreSql = process.env.QLEAVES_DATABASE_PROVIDER === "postgresql";
  if (usesPostgreSql && input.imageDataUrl) {
    throw new ApiError(400, "VALIDATION_ERROR", "Production product creation requires staged image variants");
  }

  const stagedPaths = input.stagedImages?.map((image) => image.stagingPath) ?? [];
  const finalizedImages = input.stagedImages
    ? await finalizeProductImages(input.stagedImages, slug)
    : [];
  const legacyImage = input.imageDataUrl
    ? await storeProductImage(input.imageDataUrl, slug)
    : undefined;
  const finalStoragePaths = finalizedImages.map((image) => image.storagePath);

  try {
    const product = await prisma.$transaction(async (tx) => {
      const repository = tx.product as unknown as AdminProductCreateRepository;
      const created = await repository.create({
      data: {
        slug,
        sku,
        name,
        ...(input.nameAr !== undefined ? { nameAr: input.nameAr } : {}),
        description: input.description,
        ...(input.descriptionAr !== undefined ? { descriptionAr: input.descriptionAr } : {}),
        category: input.category,
        ...(input.categoryAr !== undefined ? { categoryAr: input.categoryAr } : {}),
        ...(input.light !== undefined ? { light: input.light } : {}),
        ...(input.lightAr !== undefined ? { lightAr: input.lightAr } : {}),
        priceQar: input.priceQar,
        costPrice: input.costPrice,
        published,
        ...Object.fromEntries(
          (["compareAtPriceQar", "featured", "scientificName", "watering", "wateringAr", "humidity", "humidityAr", "soil", "soilAr", "temperature", "temperatureAr", "heightCm", "sizeNote", "sizeNoteAr", "potIncluded", "handlingNote", "handlingNoteAr", "careLevel", "placement", "needsReview", "reviewNote", "searchAliases"] as const)
            .filter((key) => input[key] !== undefined)
            .map((key) => [key, input[key]]),
        ),
        media: {
          create: mediaRows(finalizedImages, legacyImage, input.imageAltText ?? name, input.contentHash, input.catalogueCrop),
        },
      },
      select: adminProductSelection,
      });
      if (isAssignableCategory(input.category)) {
        const ids = await ensureCategories(tx);
        const placement = await tx.productCategory.create({ data: { productId: created.id, categoryId: ids.get(input.category)!, sortOrder: 0 } });
        created.categories = [{ category: { slug: input.category }, ownerPriority: placement.ownerPriority, sortOrder: placement.sortOrder }];
      }
      await tx.adminAuditLog.create({ data: managementAuditRow(actor, "product.create", { productId: created.id, slug: created.slug, priceQar: created.priceQar, published: created.published }) });
      return created;
    });

    if (stagedPaths.length > 0) {
      try {
        await removeProductImagePaths(stagedPaths);
      } catch (cleanupError) {
        console.error(JSON.stringify({
          level: "error",
          event: "staged-product-image-cleanup-failed",
          errorType: cleanupError instanceof Error ? cleanupError.name : typeof cleanupError,
        }));
      }
    }
    return toAdminProduct(product);
  } catch (error) {
    if (finalStoragePaths.length > 0) {
      await Promise.allSettled([removeProductImagePaths(finalStoragePaths)]);
    }
    if (legacyImage) {
      try {
        await removeStoredProductImage(legacyImage);
      } catch (cleanupError) {
        console.error(JSON.stringify({
          level: "error",
          event: "legacy-product-image-cleanup-failed",
          errorType: cleanupError instanceof Error ? cleanupError.name : typeof cleanupError,
        }));
      }
    }
    if (error && typeof error === "object" && (error as { code?: unknown }).code === "P2002") throw new ApiError(409, "PRODUCT_IDENTITY_CONFLICT", "A product already uses this identifier. Please try again");
    throw error;
  }
}

function productHasOrders(): ApiError {
  return new ApiError(
    409,
    "PRODUCT_HAS_ORDERS",
    "This product appears in existing orders and cannot be deleted. Unpublish it instead",
  );
}

export async function deleteAdminProduct(id: string, actor: Actor = { id: null, name: "Admin" }): Promise<void> {
  try {
    await prisma.$transaction(async tx => {
      const existing = await tx.product.findUnique({ where: { id }, select: { id: true, slug: true, priceQar: true, published: true } });
      if (!existing) throw new ApiError(404, "PRODUCT_NOT_FOUND", "Product not found");
      // Order lines keep sales history; a concurrent order is also protected by the Restrict FK.
      if (await tx.orderItem.count({ where: { productId: id } }) > 0) throw productHasOrders();
      await tx.product.delete({ where: { id } });
      await tx.adminAuditLog.create({ data: managementAuditRow(actor, "product.delete", { productId: id, slug: existing.slug, priceQar: existing.priceQar, published: existing.published }) });
    });
  } catch (error) {
    if (error && typeof error === "object" && (error as { code?: unknown }).code === "P2003") throw productHasOrders();
    throw error;
  }
}

type MediaReplaceDatabase = {
  product: { findUnique(args: { where: { id: string }; select: { slug: true; media: { select: { url: true } } } }): Promise<{ slug: string; media: Array<{ url: string }> } | null> };
  $transaction<T>(operation: (transaction: {
    productMedia: {
      deleteMany(args: { where: { productId: string } }): Promise<unknown>;
      createMany(args: { data: Array<MediaRow & { productId: string }> }): Promise<unknown>;
    };
    product: { findUnique(args: { where: { id: string }; select: typeof adminProductSelection }): Promise<AdminProductRecord | null> };
  }) => Promise<T>): Promise<T>;
};

const mediaDatabase = prisma as unknown as MediaReplaceDatabase;

export async function replaceAdminProductImages(id: string, input: ReplaceProductImagesInput): Promise<AdminProduct> {
  if (process.env.QLEAVES_DATABASE_PROVIDER === "postgresql" && input.imageDataUrl) {
    throw new ApiError(400, "VALIDATION_ERROR", "Production image replacement requires staged image variants");
  }
  const existing = await mediaDatabase.product.findUnique({
    where: { id },
    select: { slug: true, media: { select: { url: true } } },
  });
  if (!existing) throw new ApiError(404, "PRODUCT_NOT_FOUND", "Product not found");

  const finalizedImages = input.stagedImages ? await finalizeProductImages(input.stagedImages, existing.slug) : [];
  const legacyImage = input.imageDataUrl ? await storeProductImage(input.imageDataUrl, existing.slug) : undefined;

  let product: AdminProductRecord | null;
  try {
    product = await mediaDatabase.$transaction(async (transaction) => {
      await transaction.productMedia.deleteMany({ where: { productId: id } });
      await transaction.productMedia.createMany({
        data: mediaRows(finalizedImages, legacyImage, input.imageAltText, input.contentHash, input.catalogueCrop).map((row) => ({ ...row, productId: id })),
      });
      return transaction.product.findUnique({ where: { id }, select: adminProductSelection });
    });
  } catch (error) {
    await Promise.allSettled([
      removeProductImagePaths(finalizedImages.map((image) => image.storagePath)),
      ...(legacyImage ? [removeStoredProductImage(legacyImage)] : []),
    ]);
    throw error;
  }

  // The new photos are saved; old files and staging copies are best-effort cleanup.
  try {
    const obsolete = [
      ...existing.media.map((media) => storagePathFromPublicUrl(media.url)).filter((path): path is string => Boolean(path)),
      ...(input.stagedImages?.map((image) => image.stagingPath) ?? []),
    ];
    if (obsolete.length) {
      const referenced = await referencedPaths();
      await removeProductImagePaths([...new Set(obsolete)].filter(path => !referenced.has(path)));
    }
  } catch (cleanupError) {
    console.error(JSON.stringify({
      level: "error",
      event: "replaced-product-image-cleanup-failed",
      errorType: cleanupError instanceof Error ? cleanupError.name : typeof cleanupError,
    }));
  }
  return toAdminProduct(product!);
}
