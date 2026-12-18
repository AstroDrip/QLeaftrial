import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { execute, first, rows, transaction } from "../../lib/db-query.js";
import type { QueryExecutor } from "../../lib/pg-transaction.js";
import { linkSigningKey } from "../../lib/rate-limit.js";
import { ApiError } from "../../middleware/error-handler.js";
import { emailSettings, sendEmail } from "../notifications/email-provider.js";
import { removeStoredProductImage, storagePathFromPublicUrl, storeProductImage } from "../admin/product-image-storage.js";
import { referencedPaths } from "../admin/product-storage-sweep.js";
import type { OrderWithLines } from "../orders/order.repository.js";

const INVITATION_LIFETIME_DAYS = 180;
const PRODUCT_REVIEW_LIMIT = 30;
const INVITATION_DEDUPE_PREFIX = "review-invitation:";

const tokenDigest = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");
const encryptionKey = () => createHash("sha256").update(linkSigningKey(), "utf8").digest();

function encryptToken(token: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join(".");
}

function decryptToken(value: string): string {
  const [version, ivText, tagText, ciphertextText, ...extra] = value.split(".");
  if (version !== "v1" || !ivText || !tagText || !ciphertextText || extra.length) throw new Error("Invalid encrypted review token");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivText, "base64url"));
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertextText, "base64url")), decipher.final()]).toString("utf8");
}

/** Called only in the transaction that changes the order to DELIVERED. No email is sent while a DB lock is held. */
export async function createDeliveryReviewInvitations(tx: QueryExecutor, order: OrderWithLines): Promise<void> {
  if (!order.email?.trim()) return;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + INVITATION_LIFETIME_DAYS * 24 * 60 * 60 * 1000);
  const emailReady = Boolean(emailSettings());

  for (const item of order.items) {
    const existing = await first<{ id: string; submittedAt: Date | null; revokedAt: Date | null; expiresAt: Date }>(
      `SELECT "id","submittedAt","revokedAt","expiresAt" FROM public."ReviewInvitation" WHERE "orderItemId"=$1 FOR UPDATE`,
      [item.id], tx,
    );
    if (existing?.submittedAt) continue;
    if (existing && !existing.revokedAt && existing.expiresAt > now) continue;
    if (existing) {
      // Replace only an unused invitation. Previously queued jobs become harmless: their invitation ID no longer exists.
      await execute(`DELETE FROM public."ReviewInvitation" WHERE "id"=$1 AND "submittedAt" IS NULL`, [existing.id], tx);
    }

    const token = randomBytes(32).toString("base64url");
    const invitationId = randomUUID();
    const inserted = await first<{ id: string }>(
      `INSERT INTO public."ReviewInvitation" ("id","orderItemId","tokenHash","tokenCipher","expiresAt","createdAt","updatedAt")
       VALUES ($1,$2,$3,$4,$5,$6,$6) ON CONFLICT ("orderItemId") DO NOTHING RETURNING "id"`,
      [invitationId, item.id, tokenDigest(token), encryptToken(token), expiresAt, now], tx,
    );
    if (!inserted) continue;
    const dedupeKey = `${INVITATION_DEDUPE_PREFIX}${invitationId}`;
    await execute(
      `INSERT INTO public."NotificationOutbox" ("id","dedupeKey","orderId","eventType","recipient","status","nextAttemptAt","updatedAt")
       VALUES ($1,$2,$3,'REVIEW_INVITE',$4,$5,$6,$6) ON CONFLICT ("dedupeKey") DO NOTHING`,
      [randomUUID(), dedupeKey, order.id, order.email.trim(), emailReady ? "PENDING" : "DISABLED", now], tx,
    );
  }
}

/** Revokes outstanding links as soon as an admin moves a delivered order back into an earlier workflow state. */
export async function revokeDeliveryReviewInvitations(tx: QueryExecutor, orderId: string): Promise<void> {
  const now = new Date();
  await execute(
    `UPDATE public."ReviewInvitation" SET "revokedAt"=$1,"updatedAt"=$1
     WHERE "submittedAt" IS NULL AND "revokedAt" IS NULL
       AND "orderItemId" IN (SELECT "id" FROM public."OrderItem" WHERE "orderId"=$2)`,
    [now, orderId], tx,
  );
}

type InvitationRecord = {
  id: string;
  orderItemId: string;
  tokenHash: string;
  tokenCipher: string;
  expiresAt: Date;
  submittedAt: Date | null;
  revokedAt: Date | null;
  orderStatus: string;
  customerName: string;
  customerEmail: string;
  productId: string;
  productSlug: string;
  productName: string;
  productNameAr: string | null;
  imageUrl: string | null;
};

const invitationSelect = `
  SELECT ri."id",ri."orderItemId",ri."tokenHash",ri."tokenCipher",ri."expiresAt",ri."submittedAt",ri."revokedAt",
         o."status" AS "orderStatus",o."customerName",o."email" AS "customerEmail",
         p."id" AS "productId",p."slug" AS "productSlug",p."name" AS "productName",p."nameAr" AS "productNameAr",
         (SELECT pm."url" FROM public."ProductMedia" pm WHERE pm."productId"=p."id"
          ORDER BY CASE WHEN pm."purpose"='detail' THEN 0 ELSE 1 END,pm."sortOrder" ASC,pm."id" ASC LIMIT 1) AS "imageUrl"
  FROM public."ReviewInvitation" ri
  JOIN public."OrderItem" oi ON oi."id"=ri."orderItemId"
  JOIN public."Order" o ON o."id"=oi."orderId"
  JOIN public."Product" p ON p."id"=oi."productId"`;

function assertUsableInvitation(invitation: InvitationRecord | null): asserts invitation is InvitationRecord {
  if (!invitation) throw new ApiError(404, "REVIEW_INVITATION_NOT_FOUND", "This review invitation is invalid or no longer available");
  if (invitation.submittedAt) throw new ApiError(409, "REVIEW_ALREADY_SUBMITTED", "A review has already been submitted for this purchase");
  if (invitation.revokedAt || new Date(invitation.expiresAt).getTime() <= Date.now()) {
    throw new ApiError(410, "REVIEW_INVITATION_EXPIRED", "This review invitation has expired. Please contact QLeaves for help.");
  }
  if (invitation.orderStatus !== "DELIVERED") {
    throw new ApiError(404, "REVIEW_INVITATION_NOT_FOUND", "This review invitation is invalid or no longer available");
  }
}

async function findInvitation(token: string, tx?: QueryExecutor, lock = false): Promise<InvitationRecord | null> {
  if (!/^[A-Za-z0-9_-]{40,80}$/.test(token)) return null;
  return first<InvitationRecord>(
    `${invitationSelect} WHERE ri."tokenHash"=$1${lock ? ' FOR UPDATE OF ri' : ''}`,
    [tokenDigest(token)], tx,
  );
}

export async function inspectReviewInvitation(token: string) {
  const invitation = await findInvitation(token);
  assertUsableInvitation(invitation);
  return {
    product: {
      slug: invitation.productSlug,
      name: invitation.productName,
      nameAr: invitation.productNameAr,
      imageUrl: invitation.imageUrl,
    },
    customerName: invitation.customerName,
    expiresAt: new Date(invitation.expiresAt).toISOString(),
  };
}

async function storeReviewImage(dataUrl: string): Promise<string> {
  return (await storeProductImage(dataUrl, "reviews")).url;
}

async function discardReviewImage(url: string | null): Promise<void> {
  if (!url) return;
  try {
    const path = storagePathFromPublicUrl(url);
    if (!path || (await referencedPaths()).has(path)) return;
    await removeStoredProductImage({ url, storagePath: path });
  } catch {
    console.error(JSON.stringify({ level: "error", event: "review-image-cleanup-failed" }));
  }
}

export async function submitGuestReview(input: { token: string; rating: number; body: string; imageDataUrl?: string }) {
  // Validate before uploading a photo, then lock and validate again in the write transaction to close replay races.
  const preflight = await findInvitation(input.token);
  assertUsableInvitation(preflight);
  const imageUrl = input.imageDataUrl ? await storeReviewImage(input.imageDataUrl) : null;
  try {
    return await transaction(async tx => {
      const invitation = await findInvitation(input.token, tx, true);
      assertUsableInvitation(invitation);
      const id = randomUUID();
      const now = new Date();
      const inserted = await first<{ id: string }>(
        `INSERT INTO public."Review" ("id","customerName","body","rating","imageUrl","productId","orderItemId","reviewedAt","published","sortOrder","updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,false,(SELECT COALESCE(max("sortOrder"),-1)+1 FROM public."Review"),$8) RETURNING "id"`,
        [id, invitation.customerName, input.body, input.rating, imageUrl, invitation.productId, invitation.orderItemId, now], tx,
      );
      if (!inserted) throw new Error("Review insert returned no row");
      const changed = await execute(
        `UPDATE public."ReviewInvitation" SET "submittedAt"=$1,"updatedAt"=$1 WHERE "id"=$2 AND "submittedAt" IS NULL AND "revokedAt" IS NULL`,
        [now, invitation.id], tx,
      );
      if (changed !== 1) throw new ApiError(409, "REVIEW_ALREADY_SUBMITTED", "A review has already been submitted for this purchase");
      return { id, productSlug: invitation.productSlug, productName: invitation.productName, submitted: true as const };
    });
  } catch (error) {
    await discardReviewImage(imageUrl);
    if ((error as { code?: unknown })?.code === "23505") {
      throw new ApiError(409, "REVIEW_ALREADY_SUBMITTED", "A review has already been submitted for this purchase");
    }
    throw error;
  }
}

/** Sends an invitation from the existing leased notification outbox. The database stores only an authenticated ciphertext. */
export async function sendReviewInvitationEmail(input: { orderId: string; recipient: string; dedupeKey: string }): Promise<{ ok: true; providerMessageId?: string | null } | { ok: false; code: string; retryable: boolean; detail?: string }> {
  const invitationId = input.dedupeKey.startsWith(INVITATION_DEDUPE_PREFIX)
    ? input.dedupeKey.slice(INVITATION_DEDUPE_PREFIX.length)
    : "";
  if (!/^[0-9a-f-]{36}$/i.test(invitationId)) return { ok: false as const, code: "INVITATION_JOB_INVALID", retryable: false };
  const invitation = await first<InvitationRecord & { sentAt: Date | null }>(
    `${invitationSelect.replace('ri."expiresAt",ri."submittedAt",ri."revokedAt",', 'ri."expiresAt",ri."submittedAt",ri."revokedAt",ri."sentAt",')}
     WHERE ri."id"=$1 AND o."id"=$2`,
    [invitationId, input.orderId],
  );
  if (!invitation) return { ok: true as const, providerMessageId: null };
  if (invitation.customerEmail.trim().toLowerCase() !== input.recipient.trim().toLowerCase()) {
    return { ok: false as const, code: "INVITATION_RECIPIENT_MISMATCH", retryable: false };
  }
  if (invitation.sentAt) return { ok: true as const, providerMessageId: null };
  if (invitation.orderStatus !== "DELIVERED" || invitation.submittedAt || invitation.revokedAt || new Date(invitation.expiresAt).getTime() <= Date.now()) {
    return { ok: true as const, providerMessageId: null };
  }

  let token: string;
  try {
    token = decryptToken(invitation.tokenCipher);
    if (tokenDigest(token) !== invitation.tokenHash) throw new Error("Review invitation ciphertext does not match its digest");
  } catch {
    return { ok: false as const, code: "INVITATION_TOKEN_INVALID", retryable: false };
  }
  const baseUrl = (process.env.PUBLIC_SITE_URL?.trim() || "https://qleaves.qa").replace(/\/+$/, "");
  const reviewUrl = `${baseUrl}/review#token=${encodeURIComponent(token)}`;
  const customer = escapeHtml(invitation.customerName);
  const plant = escapeHtml(invitation.productName);
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;background:#f3f5ee;font-family:Arial,'Segoe UI',sans-serif;color:#1b2a1f"><main style="max-width:560px;margin:32px auto;padding:28px;background:#fff;border-radius:14px"><p style="color:#3f870b;font-weight:700;letter-spacing:.08em">QLEAVES</p><h1 style="font-size:24px">How is your plant doing?</h1><p dir="auto">Hello ${customer},</p><p>We hope your <strong>${plant}</strong> has settled in nicely. Share your experience with a quick product review.</p><p style="margin:28px 0"><a href="${escapeHtml(reviewUrl)}" style="display:inline-block;background:#3f870b;color:#fff;padding:13px 20px;border-radius:8px;text-decoration:none;font-weight:700">Rate your plant</a></p><p style="font-size:13px;color:#68756b">This private link is valid for 180 days and can be used once. It does not require an account.</p><p style="font-size:12px;color:#849087">QLeaves · Qatar</p></main></body></html>`;
  const text = `Hello ${invitation.customerName},\n\nWe hope your ${invitation.productName} has settled in nicely. Share your experience with a product review: ${reviewUrl}\n\nThis private link is valid for 180 days and can be used once. No account is required.\n\nQLeaves`;
  const result = await sendEmail({
    to: invitation.customerEmail,
    subject: "How is your QLeaves plant doing?",
    html,
    text,
    idempotencyKey: `qleaves-${input.dedupeKey}`,
  });
  if (result.ok) {
    await execute(`UPDATE public."ReviewInvitation" SET "sentAt"=COALESCE("sentAt",$1),"updatedAt"=$1 WHERE "id"=$2`, [new Date(), invitation.id]);
  }
  return result;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

type ProductReviewRecord = {
  id: string;
  customerName: string;
  body: string;
  rating: number;
  imageUrl: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
  verifiedPurchase: boolean;
};

export async function listProductReviews(productId: string) {
  const product = await first<{ id: string }>(`SELECT "id" FROM public."Product" WHERE "id"=$1 AND "published"=true`, [productId]);
  if (!product) throw new ApiError(404, "PRODUCT_NOT_FOUND", "Product not found");
  const aggregate = await first<{ averageRating: string; reviewCount: string }>(
    `SELECT COALESCE(ROUND(AVG("rating")::numeric,2),0)::text AS "averageRating",COUNT(*)::text AS "reviewCount"
     FROM public."Review" WHERE "productId"=$1 AND "published"=true`, [productId],
  );
  const distributionRows = await rows<{ rating: number; count: string }>(
    `SELECT "rating",COUNT(*)::text AS "count" FROM public."Review"
     WHERE "productId"=$1 AND "published"=true GROUP BY "rating"`, [productId],
  );
  const distribution: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const item of distributionRows) {
    if (item.rating >= 1 && item.rating <= 5) distribution[item.rating as 1 | 2 | 3 | 4 | 5] = Number(item.count);
  }
  const items = await rows<ProductReviewRecord>(
    `SELECT r."id",r."customerName",r."body",r."rating",r."imageUrl",r."reviewedAt",r."createdAt",
            (r."orderItemId" IS NOT NULL) AS "verifiedPurchase"
     FROM public."Review" r WHERE r."productId"=$1 AND r."published"=true
     ORDER BY COALESCE(r."reviewedAt",r."createdAt") DESC,r."id" ASC LIMIT $2`,
    [productId, PRODUCT_REVIEW_LIMIT],
  );
  return {
    summary: {
      averageRating: Number(aggregate?.averageRating ?? 0),
      reviewCount: Number(aggregate?.reviewCount ?? 0),
      distribution,
    },
    items: items.map(item => ({
      id: item.id,
      customerName: item.customerName,
      body: item.body,
      rating: item.rating,
      imageUrl: item.imageUrl,
      reviewedAt: (item.reviewedAt ?? item.createdAt).toISOString().slice(0, 10),
      verifiedPurchase: item.verifiedPurchase,
    })),
  };
}
