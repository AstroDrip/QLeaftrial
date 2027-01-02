import { isMissingPgSchema } from "./pg-errors.js";
import { rows } from "./db-query.js";

// The columns and tables that order safety depends on. If any is missing the database is behind the code (a migration
// was not applied before a release), and the API must say so instead of quietly taking orders without them.
export type SchemaState = "current" | "outdated";

/** True when PostgreSQL reports a missing table or column. */
export function isMissingSchema(error: unknown): boolean {
  return isMissingPgSchema(error);
}

/** Reads one row's required fields from each table; a missing table or column means "outdated". Other errors throw. */
export async function requiredSchemaState(): Promise<SchemaState> {
  try {
    // Each probe resolves required identifiers without scanning any rows.
    await Promise.all([
      rows('SELECT "id","idempotencyKey","requestFingerprint","transactionReference","paymentVerifiedAt","paymentVerifiedBy","refundRequiredAt","archivedAt","deliveryFeeQar","deliveryChargePending","deliveryFeeConfirmedAt","deliveryFeeConfirmedBy","priceConfirmationPending" FROM public."Order" LIMIT 0'),
      rows('SELECT "id","dedupeKey","leaseExpiresAt" FROM public."NotificationOutbox" LIMIT 0'),
      rows('SELECT "id" FROM public."AdminAuditLog" LIMIT 0'),
      rows('SELECT "id","productId","quantity","priceToConfirm","priceSurchargeQar","priceConfirmedAt","priceConfirmedBy" FROM public."OrderItem" LIMIT 0'),
      rows('SELECT "id","published","kind","featured","project" FROM public."BlogArticle" LIMIT 0'),
      rows('SELECT "id","source" FROM public."BlogImage" LIMIT 0'),
      rows('SELECT "id","parentId" FROM public."Category" LIMIT 0'),
      rows('SELECT "productId","categoryId","ownerPriority","sortOrder" FROM public."ProductCategory" LIMIT 0'),
      rows('SELECT "id","catalogueCrop" FROM public."ProductMedia" LIMIT 0'),
      rows('SELECT "id" FROM public."Product" LIMIT 0'),
      rows('SELECT "id" FROM public."Session" LIMIT 0'),
      rows('SELECT "id" FROM public."AdminUser" LIMIT 0'),
      rows('SELECT "id","productId","orderItemId","orderId" FROM public."Review" LIMIT 0'),
      rows('SELECT "reviewId","productId" FROM public."ReviewProduct" LIMIT 0'),
      rows('SELECT "id","name","light","lightAr","careLevel" FROM public."CareTemplate" LIMIT 0'),
      rows('SELECT "id","orderItemId","tokenHash","tokenCipher","expiresAt","submittedAt","revokedAt" FROM public."ReviewInvitation" LIMIT 0'),
      rows('SELECT "id","orderId","tokenHash","tokenCipher","expiresAt","submittedAt","revokedAt" FROM public."OrderReviewInvitation" LIMIT 0'),
      rows('SELECT "id" FROM public."StoreSettings" LIMIT 0'),
      rows('SELECT "limiter" FROM public."RateLimitBucket" LIMIT 0'),
      rows('SELECT "id" FROM public."OrderDeliveryLocation" LIMIT 0'),
    ]);
    return "current";
  } catch (error) {
    if (isMissingSchema(error)) return "outdated";
    throw error;
  }
}
