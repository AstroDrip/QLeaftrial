import { usesNetworkStorage } from "../../lib/storage-mode.js";
import { CATEGORY_TREE, categoryDescendantSlugs, isAssignableCategory } from "../../lib/category-hierarchy.js";
import { ensureCategoryTree } from "../products/category.repository.js";
import { rows,first,execute,transaction,type DbValue } from "../../lib/db-query.js";
import { safeDbInteger } from "../../lib/pg-values.js";
import { isConstraintViolation } from "../../lib/pg-errors.js";
import { isCommitUncertain } from "../../lib/pg-transaction.js";
import { adminProjection,readAdminProduct,insertProduct,updateProduct,insertMedia,touchProduct,type AdminProductRecord,type ProductPatch } from "./admin-product.repository.js";
import { managementAuditRow, insertAudit, type Actor } from "./audit.js";
import { z } from "zod";
import { pageOf, pageQuerySchema, skipFor } from "../../lib/paging.js";
import { ApiError } from "../../middleware/error-handler.js";
import type { CreateAdminProductInput, ReplaceProductImagesInput, UpdateAdminProductInput } from "./admin-product.schemas.js";
import { removeStoredProductImage, storagePathFromPublicUrl, storeProductImage } from "./product-image-storage.js";
import { finalizeProductImages, removeProductImagePaths } from "./product-upload.service.js";
import { referencedPaths } from "./product-storage-sweep.js";
import { photosFromMedia, type AdminPhoto } from "./admin-product-photos.service.js";
import { randomUUID } from "node:crypto";
import { newProductIdentity, capitalizeProductName } from "../../lib/product-identity.js";
import type { CatalogueCrop } from "../../lib/photo-framing.js";
import { MAX_PRODUCT_PHOTOS } from "../../lib/product-photos.js";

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
  const products=await rows<AdminProductRecord>(`SELECT ${adminProjection} FROM public."Product" p ORDER BY p."name",p."id"`);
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

// JavaScript's whitespace set, including BOM and non-breaking spaces. btrim treats every listed character literally.
const whitespace=" \t\n\r\v\f\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff";
const missingName=`COALESCE(btrim(p."nameAr",$2),'')=''`,missingDescription=`COALESCE(btrim(p."descriptionAr",$2),'')=''`;
const noPhoto=`NOT EXISTS (SELECT 1 FROM public."ProductMedia" m WHERE m."productId"=p."id")`;
const noCategory=`NOT EXISTS (SELECT 1 FROM public."ProductCategory" pc WHERE pc."productId"=p."id")`;
const search=`($1::text IS NULL OR ${["name","nameAr","scientificName","slug","sku","searchAliases"].map(k=>`strpos(lower(p."${k}"),lower($1))>0`).join(" OR ")})`;
const VIEWS={all:"true",drafts:'NOT p."published"',review:'p."needsReview"',featured:'p."featured"',unpriced:'p."priceQar"<=0',"no-photo":noPhoto,uncategorized:noCategory,"missing-arabic":`(${missingName} OR ${missingDescription})`} as const;
const orderings={name:'p."name",p."id"',newest:'p."createdAt" DESC,p."name",p."id"',"price-asc":'p."priceQar" ASC,p."name",p."id"',"price-desc":'p."priceQar" DESC,p."name",p."id"'} as const;
export async function listAdminProductsPage(query:z.infer<typeof adminProductPageSchema>){
  const values:DbValue[]=[query.q??null,whitespace];const bind=(v:DbValue)=>{values.push(v);return `$${values.length}`;};
  // Refer to $2 in all paths so PostgreSQL can resolve its type even without the Arabic filter.
  const filters=[search,'$2::text IS NOT NULL',VIEWS[query.view]];
  if(query.category)filters.push(query.category==="uncategorized"?noCategory:`EXISTS (SELECT 1 FROM public."ProductCategory" pc JOIN public."Category" c ON c."id"=pc."categoryId" WHERE pc."productId"=p."id" AND c."slug"=ANY(${bind(categoryDescendantSlugs(query.category))}::text[]))`);
  if(query.publication)filters.push(`p."published"=${bind(query.publication==="published")}`);
  if(query.photo)filters.push(query.photo==="missing"?noPhoto:`NOT (${noPhoto})`);
  if(query.priceMode==="unset")filters.push('p."priceQar"<=0');
  if(query.priceMode==="candidates")filters.push('p."priceQar" IN (10,99)');
  if(query.priceMode==="range"){if(query.priceMin!==undefined)filters.push(`p."priceQar">=${bind(query.priceMin)}`);if(query.priceMax!==undefined)filters.push(`p."priceQar"<=${bind(query.priceMax)}`);}
  if(query.review)filters.push('p."needsReview"');if(query.featured)filters.push('p."featured"');
  if(query.arabic)filters.push(query.arabic==="missing-name"?missingName:query.arabic==="missing-description"?missingDescription:`(${missingName} OR ${missingDescription})`);
  const condition=filters.join(" AND "),views=Object.keys(VIEWS) as Array<keyof typeof VIEWS>;
  const [items,total,counts]=await Promise.all([
    rows<AdminProductRecord>(`SELECT ${adminProjection} FROM public."Product" p WHERE ${condition} ORDER BY ${orderings[query.sort]} LIMIT $${values.length+1} OFFSET $${values.length+2}`,[...values,query.pageSize,skipFor(query.page,query.pageSize)]),
    first<{count:string}>(`SELECT count(*) AS count FROM public."Product" p WHERE ${condition}`,values),
    first<Record<keyof typeof VIEWS,string>>(`SELECT ${views.map(view=>`count(*) FILTER (WHERE ${VIEWS[view]}) AS "${view}"`).join(",")} FROM public."Product" p WHERE ${search}`,[query.q??null,whitespace])
  ]);
  return {...pageOf(items.map(toAdminProduct),query.page,query.pageSize,safeDbInteger(total?.count??0)),counts:Object.fromEntries(views.map(view=>[view,safeDbInteger(counts?.[view]??0)]))};
}

/** One product as admin sees it (after a photo change, for example). */
export async function getAdminProduct(id: string): Promise<AdminProduct> {
  const product=await readAdminProduct(id);
  if (!product) throw new ApiError(404, "PRODUCT_NOT_FOUND", "Product not found");
  return toAdminProduct(product);
}

export async function updateAdminProduct(
  id: string,
  input: UpdateAdminProductInput,
  actor: Actor = { id: null, name: "Admin" },
): Promise<AdminProduct> {
  return transaction(async tx=>{
    const existing=await readAdminProduct(id,tx,true);
    if(!existing)throw new ApiError(404,"PRODUCT_NOT_FOUND","Product not found");
    const productFields:ProductPatch={...input,...(input.name!==undefined?{name:capitalizeProductName(input.name)}:{})};
    assertSellable({published:productFields.published??existing.published,priceQar:productFields.priceQar??existing.priceQar,compareAtPriceQar:productFields.compareAtPriceQar!==undefined?productFields.compareAtPriceQar:existing.compareAtPriceQar});
    await updateProduct(tx,id,productFields);
    const product=await readAdminProduct(id,tx);if(!product)throw new Error("Product missing after update");
    const fields=Object.keys(productFields).filter(key=>productFields[key as keyof ProductPatch]!==undefined&&!Object.is(existing[key as keyof AdminProductRecord],product[key as keyof AdminProductRecord]));
    if(fields.length)await insertAudit(tx,managementAuditRow(actor,"product.update",{productId:id,slug:product.slug,fields,...(fields.includes("priceQar")?{priceQar:{from:existing.priceQar,to:product.priceQar}}:{}),...(fields.includes("published")?{published:{from:existing.published,to:product.published}}:{})}));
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
  const requiresStagedImages = usesNetworkStorage();
  if (requiresStagedImages && input.imageDataUrl) {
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

  let committed = false;
  try {
    const product=await transaction(async tx=>{
      // Only whitelisted scalar fields are read by insertProduct; upload fields are not persisted.
      const id=await insertProduct(tx,{...input,slug,sku,name,published});
      for(const row of mediaRows(finalizedImages,legacyImage,input.imageAltText??name,input.contentHash,input.catalogueCrop))await insertMedia(tx,id,row);
      if(isAssignableCategory(input.category)){
        const ids=await ensureCategoryTree(tx);
        await execute('INSERT INTO public."ProductCategory" ("productId","categoryId","sortOrder") VALUES ($1,$2,0)',[id,ids.get(input.category)!],tx);
      }
      const created=await readAdminProduct(id,tx);if(!created)throw new Error("Inserted product missing");
      await insertAudit(tx,managementAuditRow(actor,"product.create",{productId:id,slug:created.slug,priceQar:created.priceQar,published:created.published}));
      return created;
    });

    committed = true;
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
    if (!committed && !isCommitUncertain(error) && finalStoragePaths.length > 0) {
      await Promise.allSettled([removeProductImagePaths(finalStoragePaths)]);
    }
    if (!committed && !isCommitUncertain(error) && legacyImage) {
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
    if (isConstraintViolation(error,"23505","Product_slug_key") || isConstraintViolation(error,"23505","Product_sku_key")) throw new ApiError(409, "PRODUCT_IDENTITY_CONFLICT", "A product already uses this identifier. Please try again");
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
    await transaction(async tx=>{
      const existing=await readAdminProduct(id,tx,true);if(!existing)throw new ApiError(404,"PRODUCT_NOT_FOUND","Product not found");
      if(await first('SELECT "id" FROM public."OrderItem" WHERE "productId"=$1 LIMIT 1',[id],tx))throw productHasOrders();
      await execute('DELETE FROM public."Product" WHERE "id"=$1',[id],tx);
      await insertAudit(tx,managementAuditRow(actor,"product.delete",{productId:id,slug:existing.slug,priceQar:existing.priceQar,published:existing.published}));
    });
  }catch(error){if(isConstraintViolation(error,"23503","OrderItem_productId_fkey"))throw productHasOrders();throw error;}
}

export async function replaceAdminProductImages(id: string, input: ReplaceProductImagesInput): Promise<AdminProduct> {
  if (usesNetworkStorage() && input.imageDataUrl) {
    throw new ApiError(400, "VALIDATION_ERROR", "Production image replacement requires staged image variants");
  }
  const existing=await readAdminProduct(id);
  if (!existing) throw new ApiError(404, "PRODUCT_NOT_FOUND", "Product not found");

  const finalizedImages = input.stagedImages ? await finalizeProductImages(input.stagedImages, existing.slug) : [];
  const legacyImage = input.imageDataUrl ? await storeProductImage(input.imageDataUrl, existing.slug) : undefined;

  let product:AdminProductRecord;
  let oldUrls:string[]=[];
  try{
    product=await transaction(async tx=>{
      if(!await first('SELECT "id" FROM public."Product" WHERE "id"=$1 FOR UPDATE',[id],tx))throw new ApiError(404,"PRODUCT_NOT_FOUND","Product not found");
      oldUrls=(await rows<{url:string}>('SELECT "url" FROM public."ProductMedia" WHERE "productId"=$1',[id],tx)).map(row=>row.url);
      await execute('DELETE FROM public."ProductMedia" WHERE "productId"=$1',[id],tx);
      for(const row of mediaRows(finalizedImages,legacyImage,input.imageAltText,input.contentHash,input.catalogueCrop))await insertMedia(tx,id,row);
      await touchProduct(tx,id);
      const result=await readAdminProduct(id,tx);if(!result)throw new Error("Product missing after image change");return result;
    });
  }catch(error){
    if(!isCommitUncertain(error))await Promise.allSettled([removeProductImagePaths(finalizedImages.map(image=>image.storagePath)),...(legacyImage?[removeStoredProductImage(legacyImage)]:[])]);
    throw error;
  }

  // The new photos are saved; old files and staging copies are best-effort cleanup.
  try {
    const obsolete = [
      ...oldUrls.map(url => storagePathFromPublicUrl(url)).filter((path): path is string => Boolean(path)),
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
  return toAdminProduct(product);
}
