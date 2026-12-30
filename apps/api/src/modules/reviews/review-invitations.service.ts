import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { execute, first, rows, transaction } from "../../lib/db-query.js";
import type { QueryExecutor } from "../../lib/pg-transaction.js";
import { linkSigningKey } from "../../lib/rate-limit.js";
import { ApiError } from "../../middleware/error-handler.js";
import { emailSettings, sendEmail } from "../notifications/email-provider.js";
import { removeStoredProductImage, storagePathFromPublicUrl, storeProductImage } from "../admin/product-image-storage.js";
import { referencedPaths } from "../admin/product-storage-sweep.js";
import type { OrderWithLines } from "../orders/order.repository.js";
import { listProductReviews } from "./public-review.service.js";
import { inspectItemReviewInvitation, revokeItemReviewInvitations, sendItemReviewEmail, submitItemReview } from "./review-invitations.legacy.js";

const INVITATION_LIFETIME_DAYS = 180;
const ORDER_INVITATION_DEDUPE_PREFIX = "order-review-invitation:";
const LEGACY_INVITATION_DEDUPE_PREFIX = "review-invitation:";
const LEGACY_BATCH_DEDUPE_PREFIX = "review-batch:";

const notReviewedByItemLink = `NOT EXISTS (SELECT 1 FROM public."ReviewInvitation" done
  JOIN public."OrderItem" reviewed ON reviewed."id"=done."orderItemId"
  WHERE done."submittedAt" IS NOT NULL AND reviewed."orderId"=oi."orderId" AND reviewed."productId"=oi."productId")`;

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
  if (!order.email?.trim() || !order.items.length) return;
  const submittedReview = await first<{ id: string }>(
    `SELECT "id" FROM public."Review" WHERE "orderId"=$1 LIMIT 1`,
    [order.id], tx,
  );
  if (submittedReview) return;
  const open = await first<{ id: string }>(
    `SELECT oi."id" FROM public."OrderItem" oi WHERE oi."orderId"=$1 AND ${notReviewedByItemLink} LIMIT 1`,
    [order.id], tx,
  );
  if (!open) return;

  const now = new Date();
  const expiresAt = new Date(now.getTime() + INVITATION_LIFETIME_DAYS * 24 * 60 * 60 * 1000);
  const existing = await first<{ id: string; submittedAt: Date | null; expiresAt: Date }>(
    `SELECT "id","submittedAt","expiresAt"
     FROM public."OrderReviewInvitation"
     WHERE "orderId"=$1 AND "revokedAt" IS NULL
     FOR UPDATE`,
    [order.id], tx,
  );
  if (existing?.submittedAt) return;
  if (existing && existing.expiresAt > now) return;
  if (existing) {
    await execute(
      `UPDATE public."OrderReviewInvitation" SET "revokedAt"=$1,"updatedAt"=$1 WHERE "id"=$2 AND "submittedAt" IS NULL`,
      [now, existing.id], tx,
    );
  }

  const token = randomBytes(32).toString("base64url");
  const invitationId = randomUUID();
  const inserted = await first<{ id: string }>(
    `INSERT INTO public."OrderReviewInvitation" ("id","orderId","tokenHash","tokenCipher","expiresAt","createdAt","updatedAt")
     VALUES ($1,$2,$3,$4,$5,$6,$6)
     ON CONFLICT ("orderId") WHERE "revokedAt" IS NULL DO NOTHING
     RETURNING "id"`,
    [invitationId, order.id, tokenDigest(token), encryptToken(token), expiresAt, now], tx,
  );
  if (!inserted) return;

  const emailReady = Boolean(emailSettings());
  await execute(
    `INSERT INTO public."NotificationOutbox" ("id","dedupeKey","orderId","eventType","recipient","status","nextAttemptAt","updatedAt")
     VALUES ($1,$2,$3,'REVIEW_INVITE',$4,$5,$6,$6) ON CONFLICT ("dedupeKey") DO NOTHING`,
    [randomUUID(), `${ORDER_INVITATION_DEDUPE_PREFIX}${inserted.id}`, order.id, order.email.trim(), emailReady ? "PENDING" : "DISABLED", now], tx,
  );
}

/** Revokes outstanding links as soon as an admin moves a delivered order back into an earlier workflow state. */
export async function revokeDeliveryReviewInvitations(tx: QueryExecutor, orderId: string): Promise<void> {
  const now = new Date();
  await revokeItemReviewInvitations(tx, orderId);
  await execute(
    `UPDATE public."OrderReviewInvitation" SET "revokedAt"=$1,"updatedAt"=$1
     WHERE "orderId"=$2 AND "submittedAt" IS NULL AND "revokedAt" IS NULL`,
    [now, orderId], tx,
  );
}

type OrderInvitationRecord = {
  id: string;
  orderId: string;
  tokenHash: string;
  tokenCipher: string;
  expiresAt: Date;
  submittedAt: Date | null;
  revokedAt: Date | null;
  sentAt: Date | null;
  orderStatus: string;
  customerName: string;
  customerEmail: string | null;
};

type InvitationProductRecord = {
  productId: string;
  slug: string;
  name: string;
  nameAr: string | null;
  imageUrl: string | null;
  quantity: string | number;
};

const invitationSelect = `
  SELECT ori."id",ori."orderId",ori."tokenHash",ori."tokenCipher",ori."expiresAt",ori."submittedAt",ori."revokedAt",ori."sentAt",
         o."status" AS "orderStatus",o."customerName",o."email" AS "customerEmail"
  FROM public."OrderReviewInvitation" ori
  JOIN public."Order" o ON o."id"=ori."orderId"`;

async function listOrderInvitationProducts(orderId: string, tx?: QueryExecutor): Promise<InvitationProductRecord[]> {
  return rows<InvitationProductRecord>(
    `SELECT p."id" AS "productId",
            p."slug",
            p."name",
            p."nameAr",
            SUM(oi."quantity")::int AS "quantity",
            (SELECT pm."url" FROM public."ProductMedia" pm WHERE pm."productId"=p."id"
             ORDER BY CASE WHEN pm."purpose"='detail' THEN 0 ELSE 1 END,pm."sortOrder" ASC,pm."id" ASC LIMIT 1) AS "imageUrl"
     FROM public."OrderItem" oi
     JOIN public."Product" p ON p."id"=oi."productId"
     WHERE oi."orderId"=$1 AND ${notReviewedByItemLink}
     GROUP BY p."id",p."slug",p."name",p."nameAr"
     ORDER BY MIN(oi."createdAt") ASC,p."name" ASC,p."id" ASC`,
    [orderId], tx,
  );
}

function assertUsableInvitation(invitation: OrderInvitationRecord | null): asserts invitation is OrderInvitationRecord {
  if (!invitation) throw new ApiError(404, "REVIEW_INVITATION_NOT_FOUND", "This review invitation is invalid or no longer available");
  if (invitation.submittedAt) throw new ApiError(409, "REVIEW_ALREADY_SUBMITTED", "A review has already been submitted for this purchase");
  if (invitation.revokedAt || new Date(invitation.expiresAt).getTime() <= Date.now()) {
    throw new ApiError(410, "REVIEW_INVITATION_EXPIRED", "This review invitation has expired. Please contact QLeaves for help.");
  }
  if (invitation.orderStatus !== "DELIVERED") {
    throw new ApiError(404, "REVIEW_INVITATION_NOT_FOUND", "This review invitation is invalid or no longer available");
  }
}

async function findInvitation(token: string, tx?: QueryExecutor, lock = false): Promise<OrderInvitationRecord | null> {
  if (!/^[A-Za-z0-9_-]{40,80}$/.test(token)) return null;
  return first<OrderInvitationRecord>(
    `${invitationSelect} WHERE ori."tokenHash"=$1${lock ? ' FOR UPDATE OF ori' : ''}`,
    [tokenDigest(token)], tx,
  );
}

export async function inspectReviewInvitation(token: string) {
  const invitation = await findInvitation(token);
  if (!invitation) {
    const { product, ...rest } = await inspectItemReviewInvitation(token);
    return { ...rest, products: [{ ...product, quantity: 1 }] };
  }
  assertUsableInvitation(invitation);
  const products = await listOrderInvitationProducts(invitation.orderId);
  if (!products.length) throw new ApiError(404, "REVIEW_INVITATION_NOT_FOUND", "This review invitation is invalid or no longer available");
  return {
    products: products.map((product) => ({
      slug: product.slug,
      name: product.name,
      nameAr: product.nameAr,
      imageUrl: product.imageUrl,
      quantity: Number(product.quantity),
    })),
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
  // Validate before uploading a photo, then lock Order first and OrderReviewInvitation second in the write transaction.
  const preflight = await findInvitation(input.token);
  if (!preflight) return submitItemReview(input);
  assertUsableInvitation(preflight);
  const imageUrl = input.imageDataUrl ? await storeReviewImage(input.imageDataUrl) : null;
  try {
    return await transaction(async tx => {
      const lockedOrder = await first<{ id: string; status: string }>(
        `SELECT "id","status" FROM public."Order" WHERE "id"=$1 FOR UPDATE`,
        [preflight.orderId], tx,
      );
      if (!lockedOrder || lockedOrder.status !== "DELIVERED") {
        throw new ApiError(404, "REVIEW_INVITATION_NOT_FOUND", "This review invitation is invalid or no longer available");
      }

      const invitation = await findInvitation(input.token, tx, true);
      assertUsableInvitation(invitation);

      const distinctProducts = await rows<{ productId: string }>(
        `SELECT DISTINCT oi."productId" FROM public."OrderItem" oi WHERE oi."orderId"=$1 AND ${notReviewedByItemLink} ORDER BY oi."productId" ASC`,
        [invitation.orderId], tx,
      );
      if (!distinctProducts.length) {
        throw new ApiError(404, "REVIEW_INVITATION_NOT_FOUND", "This review invitation is invalid or no longer available");
      }

      const id = randomUUID();
      const now = new Date();
      const inserted = await first<{ id: string }>(
        `INSERT INTO public."Review" ("id","customerName","body","rating","imageUrl","productId","orderItemId","orderId","reviewedAt","published","sortOrder","updatedAt")
         VALUES ($1,$2,$3,$4,$5,NULL,NULL,$6,$7,false,(SELECT COALESCE(max("sortOrder"),-1)+1 FROM public."Review"),$7) RETURNING "id"`,
        [id, invitation.customerName, input.body, input.rating, imageUrl, invitation.orderId, now], tx,
      );
      if (!inserted) throw new Error("Review insert returned no row");

      for (const product of distinctProducts) {
        await execute(
          `INSERT INTO public."ReviewProduct" ("reviewId","productId","createdAt") VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
          [id, product.productId, now], tx,
        );
      }

      const changed = await execute(
        `UPDATE public."OrderReviewInvitation" SET "submittedAt"=$1,"updatedAt"=$1 WHERE "id"=$2 AND "submittedAt" IS NULL AND "revokedAt" IS NULL`,
        [now, invitation.id], tx,
      );
      if (changed !== 1) throw new ApiError(409, "REVIEW_ALREADY_SUBMITTED", "A review has already been submitted for this purchase");
      return { id, submitted: true as const };
    });
  } catch (error) {
    await discardReviewImage(imageUrl);
    if ((error as { code?: unknown })?.code === "23505") {
      throw new ApiError(409, "REVIEW_ALREADY_SUBMITTED", "A review has already been submitted for this purchase");
    }
    throw error;
  }
}

/** Sends one order-level review invitation from the existing leased notification outbox. */
export async function sendReviewInvitationEmail(input: JobInput): Promise<SendResult> {
  if (input.dedupeKey.startsWith(LEGACY_INVITATION_DEDUPE_PREFIX) || input.dedupeKey.startsWith(LEGACY_BATCH_DEDUPE_PREFIX)) {
    return sendItemReviewEmail(input);
  }
  const invitationId = input.dedupeKey.startsWith(ORDER_INVITATION_DEDUPE_PREFIX)
    ? input.dedupeKey.slice(ORDER_INVITATION_DEDUPE_PREFIX.length)
    : "";
  if (!/^[0-9a-f-]{36}$/i.test(invitationId)) return { ok: false as const, code: "INVITATION_JOB_INVALID", retryable: false };
  const invitation = await first<OrderInvitationRecord>(
    `${invitationSelect} WHERE ori."id"=$1 AND o."id"=$2`,
    [invitationId, input.orderId],
  );
  if (!invitation) return { ok: true as const, providerMessageId: null };
  if (!invitation.customerEmail?.trim() || invitation.customerEmail.trim().toLowerCase() !== input.recipient.trim().toLowerCase()) {
    return { ok: false as const, code: "INVITATION_RECIPIENT_MISMATCH", retryable: false };
  }
  if (invitation.sentAt) return { ok: true as const, providerMessageId: null };
  if (invitation.orderStatus !== "DELIVERED" || invitation.submittedAt || invitation.revokedAt || new Date(invitation.expiresAt).getTime() <= Date.now()) {
    return { ok: true as const, providerMessageId: null };
  }

  const products = await listOrderInvitationProducts(invitation.orderId);
  if (!products.length) return { ok: true as const, providerMessageId: null };

  const token = readToken(invitation);
  if (!token) return { ok: false as const, code: "INVITATION_TOKEN_INVALID", retryable: false };
  const baseUrl = siteUrl();
  const reviewUrl = `${baseUrl}/review#token=${encodeURIComponent(token)}`;
  const customer = escapeHtml(invitation.customerName);
  const many = products.length > 1;
  const title = many ? "How are your plants doing?" : "How is your plant doing?";
  const titleAr = many ? "كيف حال نباتاتك؟" : "كيف حال نبتتك؟";
  const intro = "Please share one quick review for your delivered order.";
  const introAr = "شاركنا تقييمًا واحدًا سريعًا لطلبك الذي تم توصيله.";
  const note = "This private link is valid for 180 days and can be used once to submit one review for your order. No account is required.";
  const noteAr = "هذا الرابط الخاص صالح لمدة 180 يومًا ويُستخدم مرة واحدة لإرسال تقييم واحد لطلبك، ولا يتطلب حسابًا.";

  const plantItemsHtml = products.map((product) => {
    const name = escapeHtml(product.name);
    const nameAr = product.nameAr?.trim() ? escapeHtml(product.nameAr) : "";
    const qty = Number(product.quantity);
    return `<li style="margin:6px 0"><strong>${name}</strong>${nameAr ? ` · <span dir="rtl" lang="ar">${nameAr}</span>` : ""} × ${qty}</li>`;
  }).join("");

  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;background:#f3f5ee;font-family:Arial,'Segoe UI',sans-serif;color:#1b2a1f"><main style="max-width:560px;margin:32px auto;padding:28px;background:#fff;border-radius:14px"><p style="color:#3f870b;font-weight:700;letter-spacing:.08em">QLEAVES</p><h1 style="font-size:24px">${title}</h1><p dir="auto">Hello ${customer},</p><p>${intro}</p><div dir="rtl" lang="ar"><h2 style="font-size:20px">${titleAr}</h2><p>${introAr}</p></div><ul style="margin:16px 0;padding-left:20px;color:#1b2a1f">${plantItemsHtml}</ul><p style="margin:28px 0"><a href="${escapeHtml(reviewUrl)}" style="display:inline-block;background:#3f870b;color:#fff;padding:13px 20px;border-radius:8px;text-decoration:none;font-weight:700">Review your order · قيّم طلبك</a></p><p style="font-size:13px;color:#68756b">${note}</p><p dir="rtl" lang="ar" style="font-size:13px;color:#68756b">${noteAr}</p><p style="font-size:12px;color:#849087">QLeaves · Qatar</p></main></body></html>`;

  const plantListText = products.map((product) =>
    `- ${product.name}${product.nameAr?.trim() ? ` / ${product.nameAr}` : ""} × ${Number(product.quantity)}`,
  ).join("\n");
  const text = `Hello ${invitation.customerName},\n\n${intro}\n${introAr}\n\n${plantListText}\n\nReview your order / قيّم طلبك: ${reviewUrl}\n\n${note}\n${noteAr}\n\nQLeaves`;

  const result = await sendEmail({
    to: invitation.customerEmail,
    subject: `${many ? "How are your QLeaves plants doing?" : "How is your QLeaves plant doing?"} | ${titleAr}`,
    html,
    text,
    idempotencyKey: `qleaves-${input.dedupeKey}`,
  });
  if (result.ok) {
    await execute(`UPDATE public."OrderReviewInvitation" SET "sentAt"=COALESCE("sentAt",$1),"updatedAt"=$1 WHERE "id"=$2`, [new Date(), invitation.id]);
  }
  return result;
}

type JobInput = { orderId: string; recipient: string; dedupeKey: string };
type SendResult =
  | { ok: true; providerMessageId?: string | null }
  | { ok: false; code: string; retryable: boolean; detail?: string };

const siteUrl = () => (process.env.PUBLIC_SITE_URL?.trim() || "https://qleaves.qa").replace(/\/+$/, "");

/** The plain link token, or null when the stored ciphertext cannot be read or does not match its digest. */
function readToken(invitation: OrderInvitationRecord): string | null {
  try {
    const token = decryptToken(invitation.tokenCipher);
    return tokenDigest(token) === invitation.tokenHash ? token : null;
  } catch {
    return null;
  }
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export { listProductReviews };

/** Return or create the existing order-level invitation for an administrator to share manually. */
export async function adminReviewLink(orderId: string): Promise<{ url: string; expiresAt: string }> {
  return transaction(async (tx) => {
    const order = await first<{ id: string; status: string }>(
      `SELECT "id","status" FROM public."Order" WHERE "id"=$1 FOR UPDATE`, [orderId], tx,
    );
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found");
    if (order.status !== "DELIVERED") throw new ApiError(409, "ORDER_NOT_DELIVERED", "A review link is available after delivery");
    const submitted = await first<{ id: string }>(`SELECT "id" FROM public."Review" WHERE "orderId"=$1 LIMIT 1`, [orderId], tx);
    if (submitted) throw new ApiError(409, "REVIEW_ALREADY_SUBMITTED", "A review has already been submitted for this purchase");

    const existing = await first<OrderInvitationRecord>(
      `SELECT "id","orderId","tokenHash","tokenCipher","expiresAt","submittedAt","revokedAt","sentAt",'' AS "orderStatus",'' AS "customerName",NULL::text AS "customerEmail"
       FROM public."OrderReviewInvitation" WHERE "orderId"=$1 AND "revokedAt" IS NULL FOR UPDATE`, [orderId], tx,
    );
    const now = new Date();
    if (existing && new Date(existing.expiresAt).getTime() > now.getTime()) {
      const token = readToken(existing);
      if (token) return { url: `${siteUrl()}/review#token=${encodeURIComponent(token)}`, expiresAt: new Date(existing.expiresAt).toISOString() };
    }
    if (existing) await execute(`UPDATE public."OrderReviewInvitation" SET "revokedAt"=$1,"updatedAt"=$1 WHERE "id"=$2 AND "submittedAt" IS NULL`, [now, existing.id], tx);

    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(now.getTime() + INVITATION_LIFETIME_DAYS * 24 * 60 * 60 * 1000);
    const inserted = await first<{ id: string }>(
      `INSERT INTO public."OrderReviewInvitation" ("id","orderId","tokenHash","tokenCipher","expiresAt","createdAt","updatedAt")
       VALUES ($1,$2,$3,$4,$5,$6,$6) RETURNING "id"`,
      [randomUUID(), orderId, tokenDigest(token), encryptToken(token), expiresAt, now], tx,
    );
    if (!inserted) throw new Error("Review invitation insert returned no row");
    return { url: `${siteUrl()}/review#token=${encodeURIComponent(token)}`, expiresAt: expiresAt.toISOString() };
  });
}
