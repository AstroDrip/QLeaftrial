import { randomUUID } from "node:crypto";
import { rows, first, execute, transaction, type DbValue } from "../../lib/db-query.js";
import type { QueryExecutor } from "../../lib/pg-transaction.js";
import { ApiError } from "../../middleware/error-handler.js";
import { removeStoredProductImage, storagePathFromPublicUrl, storeProductImage } from "../admin/product-image-storage.js";
import { referencedPaths } from "../admin/product-storage-sweep.js";
import type {
  AdminReview,
  CreateReviewInput,
  MoveReviewInput,
  PublicReview,
  UpdateReviewInput,
} from "./review.schemas.js";

const PUBLIC_LIMIT = 12;
const reviewProjection = `r."id",r."customerName",r."body",r."rating",r."imageUrl",r."productId",r."reviewedAt",r."location",r."label",r."sortOrder",r."published",r."createdAt",CASE WHEN p."id" IS NULL THEN NULL ELSE jsonb_build_object('slug',p."slug",'name',p."name",'nameAr',p."nameAr",'published',p."published") END AS product`;
const reviewJoin = `FROM public."Review" r LEFT JOIN public."Product" p ON p."id"=r."productId"`;

type ReviewRecord = {
  id: string;
  customerName: string;
  body: string;
  rating: number;
  imageUrl: string | null;
  productId: string | null;
  product: { slug: string; name: string; nameAr: string | null; published: boolean } | null;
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
  return {
    id: review.id,
    customerName: review.customerName,
    body: review.body,
    rating: review.rating,
    imageUrl: review.imageUrl,
    // A draft or unpublished product is never linked from the storefront.
    product: review.product?.published ? { slug: review.product.slug, name: review.product.name, nameAr: review.product.nameAr } : null,
    reviewedAt: day(review.reviewedAt),
    location: review.location,
    label: review.label,
  };
}

function toAdmin(review: ReviewRecord): AdminReview {
  return {
    id: review.id,
    customerName: review.customerName,
    body: review.body,
    rating: review.rating,
    imageUrl: review.imageUrl,
    productId: review.productId,
    productName: review.product?.name ?? null,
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
  return (await rows<ReviewRecord>(`SELECT ${reviewProjection} ${reviewJoin} WHERE r."published" ${ordering} LIMIT $1`,[PUBLIC_LIMIT])).map(toPublic);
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

export async function createReview(input: CreateReviewInput): Promise<AdminReview> {
  await requireProduct(input.productId);
  const imageUrl = input.imageDataUrl ? await storeReviewImage(input.imageDataUrl) : null;
  return transaction(async tx => {
    // Serialize review list edits, even when the list is empty. No remote calls while holding the lock.
    await execute('LOCK TABLE public."Review" IN SHARE ROW EXCLUSIVE MODE',[],tx);
    await requireProduct(input.productId,tx);
    const id=randomUUID();
    await execute(`INSERT INTO public."Review" ("id","customerName","body","rating","imageUrl","productId","reviewedAt","location","label","published","sortOrder","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,(SELECT COALESCE(max("sortOrder"),-1)+1 FROM public."Review"),$11)`,[id,input.customerName,input.body,input.rating,imageUrl,input.productId??null,asDate(input.reviewedAt)??null,emptyToNull(input.location)??null,emptyToNull(input.label)??null,input.published??false,new Date()],tx);
    return toAdmin(await readReview(id,tx));
  });
}
const editable = ["customerName","body","rating","productId","reviewedAt","location","label","published","imageUrl"] as const;
export async function updateReview(id: string, input: UpdateReviewInput): Promise<AdminReview> {
  if (!await first('SELECT "id" FROM public."Review" WHERE "id"=$1',[id])) throw new ApiError(404,"REVIEW_NOT_FOUND","Review not found");
  await requireProduct(input.productId);
  let imageUrl: string | null | undefined;
  if (input.imageDataUrl) imageUrl=await storeReviewImage(input.imageDataUrl);
  else if(input.removeImage) imageUrl=null;
  const patch={ customerName:input.customerName,body:input.body,rating:input.rating,productId:input.productId,reviewedAt:asDate(input.reviewedAt),location:emptyToNull(input.location),label:emptyToNull(input.label),published:input.published,imageUrl };
  const result=await transaction(async tx=>{
    const existing=await first<{imageUrl:string|null}>('SELECT "imageUrl" FROM public."Review" WHERE "id"=$1 FOR UPDATE',[id],tx);
    if(!existing)throw new ApiError(404,"REVIEW_NOT_FOUND","Review not found");
    await requireProduct(input.productId,tx);
    const keys=editable.filter(key=>patch[key]!==undefined);
    if(keys.length){const values:DbValue[]=keys.map(key=>patch[key]!); const sets=keys.map((key,i)=>`"${key}"=$${i+1}`); values.push(new Date(),id); await execute(`UPDATE public."Review" SET ${sets.join(",")},"updatedAt"=$${values.length-1} WHERE "id"=$${values.length}`,values,tx);}
    return {review:toAdmin(await readReview(id,tx)),previous:existing.imageUrl};
  });
  if(imageUrl!==undefined)await discardImage(result.previous);
  return result.review;
}
export async function deleteReview(id:string):Promise<void>{
  const existing=await first<{imageUrl:string|null}>('DELETE FROM public."Review" WHERE "id"=$1 RETURNING "imageUrl"',[id]);
  if(!existing)throw new ApiError(404,"REVIEW_NOT_FOUND","Review not found");
  await discardImage(existing.imageUrl);
}
export async function moveReview(id:string,{direction}:MoveReviewInput):Promise<AdminReview[]>{
  await transaction(async tx=>{
    await execute('LOCK TABLE public."Review" IN SHARE ROW EXCLUSIVE MODE',[],tx);
    const list=await rows<{id:string}>('SELECT "id" FROM public."Review" ORDER BY "sortOrder" ASC,"createdAt" DESC,"id" ASC',[],tx);
    const ids=list.map(row=>row.id);const index=ids.indexOf(id);
    if(index<0)throw new ApiError(404,"REVIEW_NOT_FOUND","Review not found");
    const target=direction==="up"?index-1:index+1;
    if(target>=0&&target<ids.length)[ids[index],ids[target]]=[ids[target],ids[index]];
    await execute(`UPDATE public."Review" r SET "sortOrder"=(t.position-1)::integer,"updatedAt"=$2 FROM unnest($1::text[]) WITH ORDINALITY AS t(id,position) WHERE r."id"=t.id`,[ids,new Date()],tx);
  });
  return listAdminReviews();
}
