import type { QueryResultRow } from "pg";
import { randomUUID } from "node:crypto";
import { rows, first, execute, transaction, type DbValue } from "../src/lib/db-query.js";
import type { QueryExecutor } from "../src/lib/pg-transaction.js";
import { safeDbInteger } from "../src/lib/pg-values.js";
import { assertFixtureTarget } from "../scripts/fixture-target.js";
import { ensureCategories } from "../src/lib/category-reconciliation.js";
import type * as Model from "../src/lib/db-rows.js";

type FixtureRows = {
  AdminUser: Model.AdminUserRow;
  StoreSettings: Model.StoreSettingsRow;
  Session: Model.SessionRow;
  Product: Model.ProductRow;
  Category: Model.CategoryRow;
  ProductCategory: Model.ProductCategoryRow;
  BlogArticle: Model.BlogArticleRow;
  BlogImage: Model.BlogImageRow;
  ProductMedia: Model.ProductMediaRow;
  Order: Model.OrderRow;
  AdminAuditLog: Model.AdminAuditLogRow;
  NotificationOutbox: Model.NotificationOutboxRow;
  OrderDeliveryLocation: Model.OrderDeliveryLocationRow;
  OrderItem: Model.OrderItemRow;
  Review: Model.ReviewRow;
  ReviewInvitation: Model.ReviewInvitationRow;
  RateLimitBucket: Model.RateLimitBucketRow;
};
type FixtureTable = keyof FixtureRows;
type InsertData = {
  AdminUser: Pick<Model.AdminUserRow,"email" | "name" | "passwordHash"> & Partial<Pick<Model.AdminUserRow,"id" | "createdAt" | "updatedAt">>;
  StoreSettings: Pick<Model.StoreSettingsRow,"id"> & Partial<Pick<Model.StoreSettingsRow,"orderingEnabled" | "commercialRegistration" | "ecommerceLicense" | "businessAddress" | "supportEmail" | "supportPhone" | "deliveryFeeQar" | "createdAt" | "updatedAt">>;
  Session: Pick<Model.SessionRow,"tokenHash" | "adminUserId" | "expiresAt"> & Partial<Pick<Model.SessionRow,"id" | "createdAt" | "updatedAt">>;
  Product: Pick<Model.ProductRow,"slug" | "sku" | "name" | "description" | "category" | "priceQar"> & Partial<Pick<Model.ProductRow,"id" | "nameAr" | "descriptionAr" | "categoryAr" | "light" | "lightAr" | "published" | "featured" | "scientificName" | "watering" | "wateringAr" | "humidity" | "humidityAr" | "soil" | "soilAr" | "temperature" | "temperatureAr" | "careLevel" | "heightCm" | "sizeNote" | "sizeNoteAr" | "handlingNote" | "handlingNoteAr" | "needsReview" | "reviewNote" | "searchAliases" | "createdAt" | "updatedAt">>;
  Category: Pick<Model.CategoryRow,"slug" | "name"> & Partial<Pick<Model.CategoryRow,"id" | "nameAr" | "parentId" | "sortOrder" | "isActive" | "createdAt" | "updatedAt">>;
  ProductCategory: Pick<Model.ProductCategoryRow,"productId" | "categoryId"> & Partial<Pick<Model.ProductCategoryRow,"ownerPriority" | "sortOrder" | "reviewRequired" | "reviewNote">>;
  BlogArticle: Pick<Model.BlogArticleRow,"slug" | "title" | "excerpt" | "author" | "topic" | "content"> & Partial<Pick<Model.BlogArticleRow,"id" | "language" | "coverId" | "published" | "publishedAt" | "createdAt" | "updatedAt" | "kind" | "featured" | "project">>;
  BlogImage: Pick<Model.BlogImageRow,"articleId" | "source" | "mimeType" | "alt"> & Partial<Pick<Model.BlogImageRow,"id">>;
  ProductMedia: Pick<Model.ProductMediaRow,"productId" | "url" | "altText" | "sortOrder"> & Partial<Pick<Model.ProductMediaRow,"id" | "width" | "height" | "purpose" | "photoKey" | "contentHash" | "catalogueCrop" | "createdAt" | "updatedAt">>;
  Order: Pick<Model.OrderRow,"orderNumber" | "customerName" | "phone" | "email" | "addressLine1" | "area" | "paymentMethod" | "subtotalQar"> & Partial<Pick<Model.OrderRow,"id" | "idempotencyKey" | "requestFingerprint" | "deliveryNotes" | "paymentStatus" | "transactionReference" | "paymentVerifiedAt" | "paymentVerifiedBy" | "refundRequiredAt" | "editSummary" | "status" | "deliveryFeeQar" | "deliveryChargePending" | "deliveryFeeConfirmedAt" | "deliveryFeeConfirmedBy" | "sheetSyncedAt" | "sheetSyncError" | "archivedAt" | "deliveryLocationManual" | "createdAt" | "updatedAt">>;
  AdminAuditLog: Pick<Model.AdminAuditLogRow,"adminName" | "action" | "detail"> & Partial<Pick<Model.AdminAuditLogRow,"id" | "adminUserId" | "orderId" | "orderNumber" | "createdAt">>;
  NotificationOutbox: Pick<Model.NotificationOutboxRow,"dedupeKey" | "orderId" | "eventType" | "recipient"> & Partial<Pick<Model.NotificationOutboxRow,"id" | "status" | "attempts" | "lastAttemptAt" | "leaseExpiresAt" | "nextAttemptAt" | "lastErrorCode" | "providerMessageId" | "sentAt" | "createdAt" | "updatedAt">>;
  OrderDeliveryLocation: Pick<Model.OrderDeliveryLocationRow,"orderId" | "latitude" | "longitude" | "formattedAddress" | "source" | "precision" | "confirmedAt"> & Partial<Pick<Model.OrderDeliveryLocationRow,"id" | "countryCode" | "accuracyMeters" | "area" | "zone" | "street" | "building" | "unit" | "landmark" | "provider" | "providerRef" | "createdAt">>;
  OrderItem: Pick<Model.OrderItemRow,"orderId" | "productId" | "productName" | "sku" | "unitPriceQar" | "quantity"> & Partial<Pick<Model.OrderItemRow,"id" | "createdAt">>;
  Review: Pick<Model.ReviewRow,"customerName" | "body" | "rating"> & Partial<Pick<Model.ReviewRow,"id" | "imageUrl" | "productId" | "orderItemId" | "reviewedAt" | "location" | "label" | "sortOrder" | "published" | "createdAt" | "updatedAt" | "publicationConsentAt" | "publicationConsentBy">>;
  ReviewInvitation: Pick<Model.ReviewInvitationRow,"orderItemId" | "tokenHash" | "tokenCipher" | "expiresAt"> & Partial<Pick<Model.ReviewInvitationRow,"id" | "sentAt" | "submittedAt" | "revokedAt" | "createdAt" | "updatedAt">>;
  RateLimitBucket: Pick<Model.RateLimitBucketRow,"limiter" | "keyHash" | "attempts" | "expiresAt"> & Partial<Pick<Model.RateLimitBucketRow,"updatedAt">>;
};
const fixtureColumns: Record<FixtureTable,readonly string[]> = {
  AdminUser: ["id", "email", "name", "passwordHash", "createdAt", "updatedAt"],
  StoreSettings: ["id", "orderingEnabled", "commercialRegistration", "ecommerceLicense", "businessAddress", "supportEmail", "supportPhone", "deliveryFeeQar", "createdAt", "updatedAt"],
  Session: ["id", "tokenHash", "adminUserId", "expiresAt", "createdAt", "updatedAt"],
  Product: ["id", "slug", "sku", "name", "nameAr", "description", "descriptionAr", "category", "categoryAr", "light", "lightAr", "priceQar", "published", "featured", "scientificName", "watering", "wateringAr", "humidity", "humidityAr", "soil", "soilAr", "temperature", "temperatureAr", "careLevel", "heightCm", "sizeNote", "sizeNoteAr", "handlingNote", "handlingNoteAr", "needsReview", "reviewNote", "searchAliases", "createdAt", "updatedAt"],
  Category: ["id", "slug", "name", "nameAr", "parentId", "sortOrder", "isActive", "createdAt", "updatedAt"],
  ProductCategory: ["productId", "categoryId", "ownerPriority", "sortOrder", "reviewRequired", "reviewNote"],
  BlogArticle: ["id", "slug", "title", "excerpt", "author", "topic", "language", "content", "coverId", "published", "publishedAt", "createdAt", "updatedAt", "kind", "featured", "project"],
  BlogImage: ["id", "articleId", "source", "mimeType", "alt"],
  ProductMedia: ["id", "productId", "url", "altText", "sortOrder", "width", "height", "purpose", "photoKey", "contentHash", "catalogueCrop", "createdAt", "updatedAt"],
  Order: ["id", "orderNumber", "idempotencyKey", "requestFingerprint", "customerName", "phone", "email", "addressLine1", "area", "deliveryNotes", "paymentMethod", "paymentStatus", "transactionReference", "paymentVerifiedAt", "paymentVerifiedBy", "refundRequiredAt", "editSummary", "status", "subtotalQar", "deliveryFeeQar", "deliveryChargePending", "deliveryFeeConfirmedAt", "deliveryFeeConfirmedBy", "sheetSyncedAt", "sheetSyncError", "archivedAt", "deliveryLocationManual", "createdAt", "updatedAt"],
  AdminAuditLog: ["id", "adminUserId", "adminName", "action", "orderId", "orderNumber", "detail", "createdAt"],
  NotificationOutbox: ["id", "dedupeKey", "orderId", "eventType", "recipient", "status", "attempts", "lastAttemptAt", "leaseExpiresAt", "nextAttemptAt", "lastErrorCode", "providerMessageId", "sentAt", "createdAt", "updatedAt"],
  OrderDeliveryLocation: ["id", "orderId", "latitude", "longitude", "formattedAddress", "countryCode", "source", "precision", "accuracyMeters", "area", "zone", "street", "building", "unit", "landmark", "provider", "providerRef", "confirmedAt", "createdAt"],
  OrderItem: ["id", "orderId", "productId", "productName", "sku", "unitPriceQar", "quantity", "createdAt"],
  Review: ["id", "customerName", "body", "rating", "imageUrl", "productId", "orderItemId", "reviewedAt", "location", "label", "sortOrder", "published", "createdAt", "updatedAt", "publicationConsentAt", "publicationConsentBy"],
  ReviewInvitation: ["id", "orderItemId", "tokenHash", "tokenCipher", "expiresAt", "sentAt", "submittedAt", "revokedAt", "createdAt", "updatedAt"],
  RateLimitBucket: ["limiter", "keyHash", "attempts", "expiresAt", "updatedAt"],
};
const generatedIds = new Set<FixtureTable>(["AdminUser", "Session", "Product", "Category", "BlogArticle", "BlogImage", "ProductMedia", "Order", "AdminAuditLog", "NotificationOutbox", "OrderDeliveryLocation", "OrderItem", "Review", "ReviewInvitation"]);
const updatedTables = new Set<FixtureTable>(["AdminUser", "StoreSettings", "Session", "Product", "Category", "BlogArticle", "ProductMedia", "Order", "NotificationOutbox", "Review", "ReviewInvitation", "RateLimitBucket"]);

// Test-only SQL insertion. Values are bound; identifiers can only come from the closed schema list.
async function insert<T extends FixtureTable>(tx:QueryExecutor,table:T,input:InsertData[T]):Promise<FixtureRows[T]>{
  const data:Record<string,DbValue>=Object.fromEntries(Object.entries(input)) as Record<string,DbValue>;
  if(generatedIds.has(table)&&data.id===undefined)data.id=randomUUID();
  if(updatedTables.has(table)&&data.updatedAt===undefined)data.updatedAt=new Date();
  const keys=Object.keys(data).filter(k=>data[k]!==undefined);
  if(!keys.length||keys.some(k=>!fixtureColumns[table].includes(k)))throw new Error('Unknown fixture column');
  const result=await first<FixtureRows[T]>(`INSERT INTO public."${table}" (${keys.map(k=>`"${k}"`).join(',')}) VALUES (${keys.map((_,i)=>`$${i+1}`).join(',')}) RETURNING *`,keys.map(k=>data[k]),tx);
  if(!result)throw new Error('Fixture insert returned no record');return result;
}
export function insertFixture<T extends FixtureTable>(table:T,input:InsertData[T]){return transaction(async tx=>{await assertFixtureTarget(tx);return insert(tx,table,input);});}
export function insertFixtures<T extends FixtureTable>(table:T,data:readonly InsertData[T][]){return transaction(async tx=>{await assertFixtureTarget(tx);for(const input of data)await insert(tx,table,input);return {count:data.length};});}
type Child<T extends FixtureTable,K extends keyof InsertData[T]> = {create: Omit<InsertData[T],K> | Omit<InsertData[T],K>[]};
function array<T>(value:T|T[]|undefined):T[]{return value===undefined?[]:Array.isArray(value)?value:[value];}
export async function insertProductFixture(input:InsertData['Product'] & {media?:Child<'ProductMedia','productId'>;categories?:Child<'ProductCategory','productId'>}){
  return transaction(async tx=>{await assertFixtureTarget(tx);const {media,categories,...data}=input;const p=await insert(tx,'Product',data);for(const m of array(media?.create))await insert(tx,'ProductMedia',{...m,productId:p.id});for(const c of array(categories?.create))await insert(tx,'ProductCategory',{...c,productId:p.id});return p;});
}
export async function insertBlogFixture(input:InsertData['BlogArticle'] & {images?:Child<'BlogImage','articleId'>}){
  return transaction(async tx=>{await assertFixtureTarget(tx);const {images,...data}=input;const p=await insert(tx,'BlogArticle',data);for(const image of array(images?.create))await insert(tx,'BlogImage',{...image,articleId:p.id});return p;});
}
export async function requireRow<T extends QueryResultRow>(sql:string,values:readonly DbValue[]=[]):Promise<T>{const result=await first<T>(sql,values);if(!result)throw new Error('Expected fixture row missing');return result;}
export async function fixtureCount(sql:string,values:readonly DbValue[]=[]):Promise<number>{return safeDbInteger((await requireRow<{count:string}>(sql,values)).count);}
export async function fixtureWrite(sql:string,values:readonly DbValue[]=[]):Promise<number>{return transaction(async tx=>{await assertFixtureTarget(tx);return execute(sql,values,tx);});}
export async function fixtureWriteRow<T extends QueryResultRow>(sql:string,values:readonly DbValue[]=[]):Promise<T>{return transaction(async tx=>{await assertFixtureTarget(tx);const result=await first<T>(sql,values,tx);if(!result)throw new Error('Fixture update returned no row');return result;});}
export async function fixtureStoreSettings(){return fixtureWrite('INSERT INTO public."StoreSettings" (id,"deliveryFeeQar","updatedAt") VALUES ($1,0,$2) ON CONFLICT (id) DO NOTHING',['storefront',new Date()]);}
export async function fixtureTreesCategory(){return transaction(async tx=>{await assertFixtureTarget(tx);const id=(await ensureCategories(tx)).get('trees');const row=await first<Model.CategoryRow>('SELECT * FROM public."Category" WHERE id=$1',[id??null],tx);if(!row)throw new Error('Category fixture missing');return row;});}
export async function withMedia(p:Model.ProductRow){return {...p,media:await rows<Model.ProductMediaRow>('SELECT * FROM public."ProductMedia" WHERE "productId"=$1 ORDER BY "sortOrder"',[p.id])};}
export async function withCategories(p:Model.ProductRow){return {...p,categories:await rows<{category:{slug:string};sortOrder:number;ownerPriority:boolean;reviewRequired:boolean;reviewNote:string|null}>(`SELECT json_build_object('slug',c.slug) AS category,pc."sortOrder",pc."ownerPriority",pc."reviewRequired",pc."reviewNote" FROM public."ProductCategory" pc JOIN public."Category" c ON c.id=pc."categoryId" WHERE pc."productId"=$1`,[p.id])};}
export async function withItems(p:Model.OrderRow){return {...p,items:await rows<Model.OrderItemRow>('SELECT * FROM public."OrderItem" WHERE "orderId"=$1 ORDER BY "createdAt",id',[p.id])};}
export async function withCategory(p:Model.ProductCategoryRow){return {...p,category:await requireRow<Model.CategoryRow>('SELECT * FROM public."Category" WHERE id=$1',[p.categoryId])};}
export async function attachOptional<T,U>(p:Promise<T|null>,fn:(row:T)=>Promise<U>){const row=await p;return row?fn(row):null;}
export async function attachAll<T,U>(p:Promise<T[]>,fn:(row:T)=>Promise<U>){return Promise.all((await p).map(fn));}
export async function attachOne<T,U>(p:Promise<T>,fn:(row:T)=>Promise<U>){return fn(await p);}
