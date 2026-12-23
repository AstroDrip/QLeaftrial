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

const INVITATION_LIFETIME_DAYS = 180;
const INVITATION_DEDUPE_PREFIX = "review-invitation:"; // one plant per email: jobs queued before batching
const BATCH_DEDUPE_PREFIX = "review-batch:"; // followed by the invitation IDs of one delivery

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
  const created: string[] = [];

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
    if (inserted) created.push(invitationId);
  }
  if (!created.length) return;

  // One email per delivery. The job names exactly the invitations made here, so a job left over from an earlier
  // delivery (whose invitations have since been replaced) can never send this delivery's links.
  await execute(
    `INSERT INTO public."NotificationOutbox" ("id","dedupeKey","orderId","eventType","recipient","status","nextAttemptAt","updatedAt")
     VALUES ($1,$2,$3,'REVIEW_INVITE',$4,$5,$6,$6) ON CONFLICT ("dedupeKey") DO NOTHING`,
    [randomUUID(), `${BATCH_DEDUPE_PREFIX}${created.join(",")}`, order.id, order.email.trim(), emailReady ? "PENDING" : "DISABLED", now], tx,
  );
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
  sentAt: Date | null;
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
  SELECT ri."id",ri."orderItemId",ri."tokenHash",ri."tokenCipher",ri."expiresAt",ri."submittedAt",ri."revokedAt",ri."sentAt",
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
export async function sendReviewInvitationEmail(input: JobInput): Promise<SendResult> {
  if (input.dedupeKey.startsWith(BATCH_DEDUPE_PREFIX)) return sendReviewBatchEmail(input);
  const invitationId = input.dedupeKey.startsWith(INVITATION_DEDUPE_PREFIX)
    ? input.dedupeKey.slice(INVITATION_DEDUPE_PREFIX.length)
    : "";
  if (!/^[0-9a-f-]{36}$/i.test(invitationId)) return { ok: false as const, code: "INVITATION_JOB_INVALID", retryable: false };
  const invitation = await first<InvitationRecord>(
    `${invitationSelect} WHERE ri."id"=$1 AND o."id"=$2`,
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

  const token = readToken(invitation);
  if (!token) return { ok: false as const, code: "INVITATION_TOKEN_INVALID", retryable: false };
  const baseUrl = siteUrl();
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

type JobInput = { orderId: string; recipient: string; dedupeKey: string };
type SendResult =
  | { ok: true; providerMessageId?: string | null }
  | { ok: false; code: string; retryable: boolean; detail?: string };

const siteUrl = () => (process.env.PUBLIC_SITE_URL?.trim() || "https://qleaves.qa").replace(/\/+$/, "");

/** The plain link token, or null when the stored ciphertext cannot be read or does not match its digest. */
function readToken(invitation: InvitationRecord): string | null {
  try {
    const token = decryptToken(invitation.tokenCipher);
    return tokenDigest(token) === invitation.tokenHash ? token : null;
  } catch {
    return null;
  }
}

/** One email listing every plant of a delivery, each with its own private review link. */
async function sendReviewBatchEmail(input: JobInput): Promise<SendResult> {
  const ids = input.dedupeKey.slice(BATCH_DEDUPE_PREFIX.length).split(",");
  if (!ids.every((id) => /^[0-9a-f-]{36}$/i.test(id))) return { ok: false, code: "INVITATION_JOB_INVALID", retryable: false };
  const invitations = await rows<InvitationRecord>(
    `${invitationSelect} WHERE ri."id"=ANY($1::text[]) AND o."id"=$2 ORDER BY oi."createdAt",oi."id"`,
    [ids, input.orderId],
  );
  if (!invitations.length) return { ok: true, providerMessageId: null };
  const { customerEmail, customerName } = invitations[0];
  if (customerEmail.trim().toLowerCase() !== input.recipient.trim().toLowerCase()) {
    return { ok: false, code: "INVITATION_RECIPIENT_MISMATCH", retryable: false };
  }
  // A batch is marked sent in one statement, so any sent row means this email has already gone.
  if (invitations.some((invitation) => invitation.sentAt)) return { ok: true, providerMessageId: null };
  const open = invitations.filter((invitation) => invitation.orderStatus === "DELIVERED" && !invitation.submittedAt
    && !invitation.revokedAt && new Date(invitation.expiresAt).getTime() > Date.now());
  if (!open.length) return { ok: true, providerMessageId: null };

  const baseUrl = siteUrl();
  const plants: { invitation: InvitationRecord; url: string }[] = [];
  for (const invitation of open) {
    const token = readToken(invitation);
    if (!token) return { ok: false, code: "INVITATION_TOKEN_INVALID", retryable: false };
    plants.push({ invitation, url: `${baseUrl}/review#token=${encodeURIComponent(token)}` });
  }

  const cards = plants.map(({ invitation, url }) => {
    const name = escapeHtml(invitation.productName);
    const nameAr = invitation.productNameAr?.trim() ? escapeHtml(invitation.productNameAr) : "";
    const path = invitation.imageUrl ?? "";
    const image = /^https?:\/\//i.test(path) ? path : path.startsWith("/") ? `${baseUrl}${path}` : "";
    return `<div style="margin:16px 0;padding:16px;border:1px solid #dfe5da;border-radius:10px">`
      + (image ? `<img src="${escapeHtml(image)}" alt="${name}" width="96" style="display:block;width:96px;height:auto;border-radius:8px;margin-bottom:10px">` : "")
      + `<p style="margin:0;font-weight:700">${name}</p>`
      + (nameAr ? `<p dir="rtl" lang="ar" style="margin:4px 0 0">${nameAr}</p>` : "")
      + `<p style="margin:14px 0 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#3f870b;color:#fff;padding:11px 18px;border-radius:8px;text-decoration:none;font-weight:700">Rate this plant · قيّم هذه النبتة</a></p></div>`;
  }).join("");
  const many = plants.length > 1;
  const intro = many ? "You can review each plant separately." : "Share your experience with a quick review.";
  const introAr = many ? "يمكنك تقييم كل نبتة على حدة." : "شاركنا تجربتك بتقييم سريع.";
  const note = many ? "Each private link is valid for 180 days and can be used once. No account is required."
    : "This private link is valid for 180 days and can be used once. No account is required.";
  const noteAr = many ? "كل رابط خاص صالح لمدة 180 يومًا ويُستخدم مرة واحدة، ولا يتطلب حسابًا."
    : "هذا الرابط الخاص صالح لمدة 180 يومًا ويُستخدم مرة واحدة، ولا يتطلب حسابًا.";
  const title = many ? "How are your plants doing?" : "How is your plant doing?";
  const titleAr = many ? "كيف حال نباتاتك؟" : "كيف حال نبتتك؟";

  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;background:#f3f5ee;font-family:Arial,'Segoe UI',sans-serif;color:#1b2a1f"><main style="max-width:560px;margin:32px auto;padding:28px;background:#fff;border-radius:14px"><p style="color:#3f870b;font-weight:700;letter-spacing:.08em">QLEAVES</p><h1 style="font-size:24px">${title}</h1><p dir="auto">Hello ${escapeHtml(customerName)},</p><p>${intro}</p><div dir="rtl" lang="ar"><h2 style="font-size:20px">${titleAr}</h2><p>${introAr}</p></div>${cards}<p style="font-size:13px;color:#68756b">${note}</p><p dir="rtl" lang="ar" style="font-size:13px;color:#68756b">${noteAr}</p><p style="font-size:12px;color:#849087">QLeaves · Qatar</p></main></body></html>`;
  const list = plants.map(({ invitation, url }) => `- ${invitation.productName}${invitation.productNameAr?.trim() ? ` / ${invitation.productNameAr}` : ""}\n  ${url}`).join("\n\n");
  const text = `Hello ${customerName},\n\n${intro}\n${introAr}\n\n${list}\n\n${note}\n${noteAr}\n\nQLeaves`;

  const result = await sendEmail({
    to: customerEmail,
    subject: `${many ? "How are your QLeaves plants doing?" : "How is your QLeaves plant doing?"} | ${titleAr}`,
    html,
    text,
    // The job key lists every ID and can exceed the provider's 256-character limit, so send its digest.
    idempotencyKey: `qleaves-review-batch-${tokenDigest(input.dedupeKey)}`,
  });
  if (result.ok) {
    await execute(`UPDATE public."ReviewInvitation" SET "sentAt"=$1,"updatedAt"=$1 WHERE "id"=ANY($2::text[])`,
      [new Date(), open.map((invitation) => invitation.id)]);
  }
  return result;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export { listProductReviews };
