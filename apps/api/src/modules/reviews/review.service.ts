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
} from "./review.schemas.js";

const PUBLIC_LIMIT = 12;
const reviewProjection = `r."id",r."customerName",r."body",r."rating",r."imageUrl",r."productId",r."orderItemId",r."orderId",r."reviewedAt",r."location",r."label",r."sortOrder",r."published",r."createdAt",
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
     WHERE r."published" AND r."rating"=5 AND EXISTS (
       SELECT 1 FROM public."Product" p
       WHERE p."published" AND (
         p."id"=r."productId"
         OR EXISTS (SELECT 1 FROM public."ReviewProduct" rp WHERE rp."reviewId"=r."id" AND rp."productId"=p."id")
       )
     )
     ORDER BY COALESCE(r."reviewedAt",r."createdAt") DESC,r."createdAt" DESC,r."id" ASC LIMIT $1`,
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
export async function updateReview(id: string, input: UpdateReviewInput): Promise<AdminReview> {
  const prior = await first<{orderItemId:string|null;orderId:string|null;productId:string|null}>('SELECT "orderItemId","orderId","productId" FROM public."Review" WHERE "id"=$1',[id]);
  if (!prior) throw new ApiError(404,"REVIEW_NOT_FOUND","Review not found");
  if ((prior.orderItemId || prior.orderId) && input.productId !== undefined && input.productId !== prior.productId) throw new ApiError(409,"VERIFIED_REVIEW_PRODUCT_LOCKED","A verified purchase review cannot be reassigned");
  await requireProduct(input.productId);
  let imageUrl: string | null | undefined;
  if (input.imageDataUrl) imageUrl=await storeReviewImage(input.imageDataUrl);
  else if(input.removeImage) imageUrl=null;
  const patch={ customerName:input.customerName,body:input.body,rating:input.rating,productId:input.productId,reviewedAt:asDate(input.reviewedAt),location:emptyToNull(input.location),label:emptyToNull(input.label),published:input.published,imageUrl };
  const result=await transaction(async tx=>{
    const existing=await first<{imageUrl:string|null;orderItemId:string|null;orderId:string|null;productId:string|null}>('SELECT "imageUrl","orderItemId","orderId","productId" FROM public."Review" WHERE "id"=$1 FOR UPDATE',[id],tx);
    if(!existing)throw new ApiError(404,"REVIEW_NOT_FOUND","Review not found");
    await requireProduct(input.productId,tx);
    if ((existing.orderItemId || existing.orderId) && input.productId !== undefined && input.productId !== existing.productId) throw new ApiError(409,"VERIFIED_REVIEW_PRODUCT_LOCKED","A verified purchase review cannot be reassigned");
    const keys=editable.filter(key=>patch[key]!==undefined);
    if(keys.length){const values:DbValue[]=keys.map(key=>patch[key]!); const sets=keys.map((key,i)=>`"${key}"=$${i+1}`); values.push(new Date(),id); await execute(`UPDATE public."Review" SET ${sets.join(",")},"updatedAt"=$${values.length-1} WHERE "id"=$${values.length}`,values,tx);}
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
