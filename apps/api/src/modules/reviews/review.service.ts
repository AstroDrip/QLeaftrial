import { randomUUID } from "node:crypto";
import { rows, first, execute, transaction, type DbValue } from "../../lib/db-query.js";
import type { QueryExecutor } from "../../lib/pg-transaction.js";
import { ApiError } from "../../middleware/error-handler.js";
import { removeStoredProductImage, storagePathFromPublicUrl, storeProductImage } from "../admin/product-image-storage.js";
import { referencedPaths } from "../admin/product-storage-sweep.js";
import type {
  AdminReview,
  PublicReview,
  UpdateReviewInput,
  CreateManualReviewInput,
} from "./review.schemas.js";
import type { Actor } from "../admin/audit.js";

const PUBLIC_LIMIT = 12;
const reviewProjection = `r."id",r."customerName",r."body",r."rating",r."imageUrl",r."productId",r."orderItemId",r."orderId",r."reviewedAt",r."location",r."label",r."sortOrder",r."published",r."createdAt",r."publicationConsentAt",r."publicationConsentBy",
  COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id',p."id",'slug',p."slug",'name',p."name",'nameAr',p."nameAr",'published',p."published") ORDER BY p."name" ASC,p."id" ASC)
    FROM public."Product" p
    WHERE p."id"=r."productId"
       OR EXISTS (SELECT 1 FROM public."ReviewProduct" rp WHERE rp."reviewId"=r."id" AND rp."productId"=p."id")
  ),'[]'::jsonb) AS products`;
const reviewJoin = `FROM public."Review" r`;

type ReviewProductEntry = { id: string; slug: string; name: string; nameAr: string | null; published: boolean };
type ReviewRecord = {
  id: string;
  customerName: string;
  body: string;
  rating: number;
  imageUrl: string | null;
  productId: string | null;
  orderItemId: string | null;
  orderId: string | null;
  products: ReviewProductEntry[];
  reviewedAt: Date | null;
  location: string | null;
  label: string | null;
  sortOrder: number;
  published: boolean;
  createdAt: Date;
  publicationConsentAt: Date | null;
  publicationConsentBy: string | null;
};

const day = (value: Date | null) => (value ? value.toISOString().slice(0, 10) : null);
const emptyToNull = (value: string | null | undefined) => (value === undefined ? undefined : value?.trim() ? value.trim() : null);
const asDate = (value: string | null | undefined) => (value === undefined ? undefined : value ? new Date(`${value}T00:00:00Z`) : null);

function toPublic(review: ReviewRecord): PublicReview {
  // Draft or unpublished products are never linked from the storefront.
  const publishedProducts = review.products
    .filter((entry) => entry.published)
    .map(({ slug, name, nameAr }) => ({ slug, name, nameAr }));
  return {
    id: review.id,
    customerName: review.customerName,
    body: review.body,
    rating: review.rating,
    imageUrl: review.imageUrl,
    product: publishedProducts[0] ?? null,
    products: publishedProducts,
    reviewedAt: day(review.reviewedAt),
    location: review.location,
    label: review.label,
  };
}

function toAdmin(review: ReviewRecord): AdminReview {
  const products = review.products.map(({ id, slug, name, nameAr }) => ({ id, slug, name, nameAr }));
  return {
    id: review.id,
    customerName: review.customerName,
    body: review.body,
    rating: review.rating,
    imageUrl: review.imageUrl,
    productId: review.productId,
    orderItemId: review.orderItemId,
    orderId: review.orderId,
    verifiedPurchase: review.orderId !== null || review.orderItemId !== null,
    productName: products.map((entry) => entry.name).join(", ") || null,
    products,
    reviewedAt: day(review.reviewedAt),
    location: review.location,
    label: review.label,
    sortOrder: review.sortOrder,
    published: review.published,
    createdAt: review.createdAt.toISOString(),
    publicationConsentAt: review.publicationConsentAt?.toISOString() ?? null,
    publicationConsentBy: review.publicationConsentBy,
  };
}

const ordering = 'ORDER BY r."sortOrder" ASC,r."createdAt" DESC,r."id" ASC';
async function readReview(id:string, tx:QueryExecutor):Promise<ReviewRecord> {
  const record = await first<ReviewRecord>(`SELECT ${reviewProjection} ${reviewJoin} WHERE r."id"=$1`,[id],tx);
  if (!record) throw new ApiError(404,"REVIEW_NOT_FOUND","Review not found");
  return record;
}
export async function listPublishedReviews(): Promise<PublicReview[]> {
  return (await rows<ReviewRecord>(
    `SELECT ${reviewProjection} ${reviewJoin}
     WHERE r."published" AND (
       (r."orderId" IS NULL AND r."orderItemId" IS NULL AND r."publicationConsentAt" IS NOT NULL AND r."id" IN (
         SELECT manual."id" FROM public."Review" manual WHERE manual."published" AND manual."orderId" IS NULL AND manual."orderItemId" IS NULL AND manual."publicationConsentAt" IS NOT NULL
         ORDER BY manual."sortOrder" ASC,manual."createdAt" DESC,manual."id" ASC LIMIT $1
       ))
       OR (COALESCE(r."orderId",r."orderItemId") IS NOT NULL AND r."rating"=5 AND EXISTS (
         SELECT 1 FROM public."Product" p WHERE p."published" AND (
           p."id"=r."productId" OR EXISTS (SELECT 1 FROM public."ReviewProduct" rp WHERE rp."reviewId"=r."id" AND rp."productId"=p."id")
         ) AND r."id" IN (
           SELECT eligible."id" FROM public."Review" eligible WHERE eligible."published" AND COALESCE(eligible."orderId",eligible."orderItemId") IS NOT NULL AND eligible."rating"=5
             AND EXISTS (SELECT 1 FROM public."Product" ep WHERE ep."published" AND (ep."id"=eligible."productId" OR EXISTS (SELECT 1 FROM public."ReviewProduct" erp WHERE erp."reviewId"=eligible."id" AND erp."productId"=ep."id")))
           ORDER BY COALESCE(eligible."reviewedAt",eligible."createdAt") DESC,eligible."createdAt" DESC,eligible."id" ASC LIMIT $1
         )
       ))
     )
     ORDER BY CASE WHEN r."orderId" IS NULL THEN 0 ELSE 1 END,r."sortOrder" ASC,COALESCE(r."reviewedAt",r."createdAt") DESC,r."createdAt" DESC,r."id" ASC`,
    [PUBLIC_LIMIT],
  )).map(toPublic);
}
export async function listAdminReviews(): Promise<AdminReview[]> {
  return (await rows<ReviewRecord>(`SELECT ${reviewProjection} ${reviewJoin} ${ordering}`)).map(toAdmin);
}
async function requireProduct(productId: string | null | undefined, tx?:QueryExecutor): Promise<void> {
  if (!productId) return;
  if (!await first('SELECT "id" FROM public."Product" WHERE "id"=$1',[productId],tx)) throw new ApiError(400, "VALIDATION_ERROR", "The selected product does not exist");
}

export async function createManualReview(input: CreateManualReviewInput, actor: Actor): Promise<AdminReview> {
  await requireProduct(input.productId);
  const imageUrl = input.imageDataUrl ? await storeReviewImage(input.imageDataUrl) : null;
  try {
    return await transaction(async tx => {
      await requireProduct(input.productId, tx);
      const id = randomUUID();
      await execute(`INSERT INTO public."Review" ("id","customerName","body","rating","imageUrl","productId","reviewedAt","location","label","sortOrder","published","publicationConsentAt","publicationConsentBy","updatedAt")
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,(SELECT COALESCE(MAX("sortOrder"),-1)+1 FROM public."Review" WHERE "orderId" IS NULL AND "orderItemId" IS NULL),$10,$11,$12,now())`,
        [id,input.customerName,input.body,input.rating,imageUrl,input.productId ?? null,asDate(input.reviewedAt) ?? null,emptyToNull(input.location) ?? null,emptyToNull(input.label) ?? null,input.published,input.permissionConfirmed ? new Date() : null,input.permissionConfirmed ? actor.name : null],tx);
      return toAdmin(await readReview(id,tx));
    });
  } catch (error) {
    if (imageUrl) await discardImage(imageUrl);
    throw error;
  }
}

export async function moveManualReview(id: string, direction: "up" | "down"): Promise<void> {
  await transaction(async tx => {
    const current = await first<{id:string;sortOrder:number}>('SELECT "id","sortOrder" FROM public."Review" WHERE "id"=$1 AND "orderId" IS NULL AND "orderItemId" IS NULL FOR UPDATE',[id],tx);
    if (!current) throw new ApiError(409,"MANUAL_REVIEW_REQUIRED","Only manual Customer Stories can be reordered");
    const neighbor = await first<{id:string;sortOrder:number}>(`SELECT "id","sortOrder" FROM public."Review" WHERE "orderId" IS NULL AND "orderItemId" IS NULL AND ("sortOrder", "id") ${direction === "up" ? "<" : ">"} ($1,$2) ORDER BY "sortOrder" ${direction === "up" ? "DESC" : "ASC"},"id" ${direction === "up" ? "DESC" : "ASC"} LIMIT 1 FOR UPDATE`,[current.sortOrder,current.id],tx);
    if (!neighbor) return;
    await execute('UPDATE public."Review" SET "sortOrder"=CASE WHEN "id"=$1 THEN $2::integer ELSE $3::integer END,"updatedAt"=now() WHERE "id" IN ($1,$4)',[id,neighbor.sortOrder,current.sortOrder,neighbor.id],tx);
  });
}

// Review photos share the product image store (and its size, type and content checks).
async function storeReviewImage(dataUrl: string): Promise<string> {
  return (await storeProductImage(dataUrl, "reviews")).url;
}

async function discardImage(url: string | null): Promise<void> {
  if (!url) return;
  try {
    const path = storagePathFromPublicUrl(url);
    if (!path || (await referencedPaths()).has(path)) return;
    await removeStoredProductImage({ url, storagePath: path });
  } catch {
    // The review is already saved; a leftover file is harmless and must not fail the request.
    console.error(JSON.stringify({ level: "error", event: "review-image-cleanup-failed" }));
  }
}

const editable = ["customerName","body","rating","productId","reviewedAt","location","label","published","imageUrl"] as const;
export async function updateReview(id: string, input: UpdateReviewInput, actor: Actor): Promise<AdminReview> {
  const prior = await first<{orderItemId:string|null;orderId:string|null;productId:string|null}>('SELECT "orderItemId","orderId","productId" FROM public."Review" WHERE "id"=$1',[id]);
  if (!prior) throw new ApiError(404,"REVIEW_NOT_FOUND","Review not found");
  if ((prior.orderItemId || prior.orderId) && input.productId !== undefined && input.productId !== prior.productId) throw new ApiError(409,"VERIFIED_REVIEW_PRODUCT_LOCKED","A verified purchase review cannot be reassigned");
  await requireProduct(input.productId);
  let imageUrl: string | null | undefined;
  if (input.imageDataUrl) imageUrl=await storeReviewImage(input.imageDataUrl);
  else if(input.removeImage) imageUrl=null;
  const patch={ customerName:input.customerName,body:input.body,rating:input.rating,productId:input.productId,reviewedAt:asDate(input.reviewedAt),location:emptyToNull(input.location),label:emptyToNull(input.label),published:input.published,imageUrl };
  const result=await transaction(async tx=>{
    const existing=await first<{imageUrl:string|null;orderItemId:string|null;orderId:string|null;productId:string|null;customerName:string;body:string;rating:number;publicationConsentAt:Date|null}>('SELECT "imageUrl","orderItemId","orderId","productId","customerName","body","rating","publicationConsentAt" FROM public."Review" WHERE "id"=$1 FOR UPDATE',[id],tx);
    if(!existing)throw new ApiError(404,"REVIEW_NOT_FOUND","Review not found");
    await requireProduct(input.productId,tx);
    if ((existing.orderItemId || existing.orderId) && input.productId !== undefined && input.productId !== existing.productId) throw new ApiError(409,"VERIFIED_REVIEW_PRODUCT_LOCKED","A verified purchase review cannot be reassigned");
    const manual = !existing.orderId && !existing.orderItemId;
    const materialChange = input.customerName !== undefined && input.customerName !== existing.customerName || input.body !== undefined && input.body !== existing.body || input.rating !== undefined && input.rating !== existing.rating || input.productId !== undefined && input.productId !== existing.productId || imageUrl !== undefined && imageUrl !== existing.imageUrl || input.removeImage === true;
    const grant = manual && input.permissionConfirmed === true;
    const revoke = manual && materialChange && !grant;
    const publish = manual && input.published === true && !grant && (!existing.publicationConsentAt || materialChange);
    if (publish) throw new ApiError(409,"CUSTOMER_PERMISSION_REQUIRED","Confirm customer permission before publishing this story");
    // A manual story's "published" is decided below from consent, so it must not also be set here.
    const keys=editable.filter(key=>patch[key]!==undefined && !(manual && key==="published"));
    const values:DbValue[]=keys.map(key=>patch[key]!);
    const sets=keys.map((key,i)=>`"${key}"=$${i+1}`);
    if (manual && (input.published !== undefined || revoke)) { const nextPublished: boolean = revoke || publish ? false : (input.published ?? false); values.push(nextPublished); sets.push(`"published"=$${values.length}`); }
    if (manual && (grant || revoke)) {
      values.push(grant ? new Date() : null); sets.push(`"publicationConsentAt"=$${values.length}`);
      values.push(grant ? actor.name : null); sets.push(`"publicationConsentBy"=$${values.length}`);
    }
    if(keys.length || (manual && (input.published !== undefined || revoke)) || grant || revoke){values.push(new Date(),id); await execute(`UPDATE public."Review" SET ${sets.join(",")},"updatedAt"=$${values.length-1} WHERE "id"=$${values.length}`,values,tx);}
    return {review:toAdmin(await readReview(id,tx)),previous:existing.imageUrl};
  }).catch(async error => { if (imageUrl) await discardImage(imageUrl); throw error; });
  if(imageUrl!==undefined)await discardImage(result.previous);
  return result.review;
}
export async function deleteReview(id:string):Promise<void>{
  const existing=await first<{imageUrl:string|null}>('DELETE FROM public."Review" WHERE "id"=$1 RETURNING "imageUrl"',[id]);
  if(!existing)throw new ApiError(404,"REVIEW_NOT_FOUND","Review not found");
  await discardImage(existing.imageUrl);
}
