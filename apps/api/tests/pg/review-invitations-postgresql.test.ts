import { createHash, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closePool } from "../../src/lib/pg-pool.js";
import { linkSigningKey } from "../../src/lib/rate-limit.js";
import { deliverNotification } from "../../src/modules/notifications/outbox.js";
import { first } from "../../src/lib/db-query.js";
import type { OrderItemRow, ReviewRow } from "../../src/lib/db-rows.js";
import { createApp } from "../../src/app";
import { fixtureWrite, fixtureWriteRow } from "../sql-fixtures.js";
import { loggedInAgent, resetDatabase, seededProduct, validOrder } from "../helpers";

const digest = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");
const key = () => createHash("sha256").update(linkSigningKey(), "utf8").digest();

// Test-only extraction: in production the raw token is sent only to the purchaser and is never returned by an API.
function revealCiphertext(value: string): string {
  const [version, iv, tag, ciphertext] = value.split(".");
  if (version !== "v1" || !iv || !tag || !ciphertext) throw new Error("Invalid test invitation ciphertext");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
}

async function createDeliveredPurchase() {
  const product = await seededProduct("house-plant");
  const app = createApp();
  const created = await request(app).post("/api/v1/orders")
    .set("Idempotency-Key", `review-test-${randomUUID()}`)
    .send(validOrder({ items: [{ productId: product.id, quantity: 1 }] }));
  expect(created.status).toBe(201);
  const admin = await loggedInAgent();
  await admin.patch(`/api/v1/admin/orders/${created.body.id}/status`).send({ status: "DELIVERED" }).expect(200);
  const invite = await first<{ id: string; tokenHash: string; tokenCipher: string; orderItemId: string; expiresAt: Date; submittedAt: Date | null; revokedAt: Date | null }>(
    `SELECT ri.* FROM public."ReviewInvitation" ri JOIN public."OrderItem" oi ON oi."id"=ri."orderItemId" WHERE oi."orderId"=$1`,
    [created.body.id],
  );
  if (!invite) throw new Error("Delivered purchase did not create a review invitation");
  return { product, app, admin, orderId: created.body.id as string, orderItemId: invite.orderItemId, invite, token: revealCiphertext(invite.tokenCipher) };
}

describe("delivered-purchase review invitations", () => {
  beforeEach(async () => {
    // Keep this suite offline: the existing notification worker must see email as unconfigured.
    delete process.env.EMAIL_PROVIDER_API_KEY;
    delete process.env.ORDER_NOTIFICATION_EMAIL;
    await resetDatabase();
  });
  afterAll(() => closePool());

  it("does not create an invitation before delivery, and creates one per purchased order item on delivery", async () => {
    const product = await seededProduct("house-plant");
    const created = await request(createApp()).post("/api/v1/orders")
      .set("Idempotency-Key", `review-test-${randomUUID()}`)
      .send(validOrder({ items: [{ productId: product.id, quantity: 1 }] })).expect(201);
    expect(await first<{ count: string }>(`SELECT count(*)::text AS count FROM public."ReviewInvitation"`)).toMatchObject({ count: "0" });

    const admin = await loggedInAgent();
    await admin.patch(`/api/v1/admin/orders/${created.body.id}/status`).send({ status: "DELIVERED" }).expect(200);
    expect(await first<{ count: string }>(`SELECT count(*)::text AS count FROM public."ReviewInvitation"`)).toMatchObject({ count: "1" });
    expect(await first<{ eventType: string; status: string }>(`SELECT "eventType","status" FROM public."NotificationOutbox" WHERE "eventType"='REVIEW_INVITE'`)).toMatchObject({ eventType: "REVIEW_INVITE", status: "DISABLED" });
  });

  it("validates ratings, review text and uploaded image content before writing", async () => {
    const purchase = await createDeliveredPurchase();
    for (const rating of [0, 6, 1.5, -1]) {
      await request(purchase.app).post("/api/v1/review-invitations/submit").send({ token: purchase.token, rating, body: "A valid length review body for the test." }).expect(400);
    }
    await request(purchase.app).post("/api/v1/review-invitations/submit").send({ token: purchase.token, rating: 5, body: "short" }).expect(400);
    await request(purchase.app).post("/api/v1/review-invitations/submit").send({ token: purchase.token, rating: 5, body: "A review body of valid length but an invalid photo.", imageDataUrl: "data:image/svg+xml;base64,PHN2Zz4=" }).expect(400);
    await request(purchase.app).post("/api/v1/review-invitations/submit").send({ token: purchase.token, rating: 5, body: "A valid review body but a forged verified-purchase flag.", verifiedPurchase: true }).expect(400);
    const invitation = await first<{ submittedAt: Date | null }>(`SELECT "submittedAt" FROM public."ReviewInvitation" WHERE "id"=$1`, [purchase.invite.id]);
    expect(invitation?.submittedAt).toBeNull();
    expect(await first<{ count: string }>(`SELECT count(*)::text AS count FROM public."Review"`)).toMatchObject({ count: "0" });
  });

  it("allows only one of two concurrent submissions for the same invitation", async () => {
    const purchase = await createDeliveredPurchase();
    const submit = () => request(purchase.app).post("/api/v1/review-invitations/submit").send({
      token: purchase.token,
      rating: 5,
      body: "A single purchased plant can receive only one review from this invitation.",
    });
    const responses = await Promise.all([submit(), submit()]);
    expect(responses.map(response => response.status).sort()).toEqual([201, 409]);
    expect(await first<{ count: string }>(`SELECT count(*)::text AS count FROM public."Review" WHERE "orderItemId"=$1`, [purchase.orderItemId])).toMatchObject({ count: "1" });
  });

  it("accepts a valid guest token once and binds the review to the purchased product and order item", async () => {
    const purchase = await createDeliveredPurchase();
    const inspected = await request(purchase.app).post("/api/v1/review-invitations/inspect").send({ token: purchase.token }).expect(200);
    expect(inspected.body.product).toMatchObject({ slug: "house-plant", name: "House Plant" });
    expect(inspected.body).not.toHaveProperty("orderId");
    expect(inspected.body).not.toHaveProperty("orderNumber");
    expect(inspected.body).not.toHaveProperty("email");
    expect(inspected.body).not.toHaveProperty("tokenHash");
    expect(inspected.body).not.toHaveProperty("tokenCipher");

    const submitted = await request(purchase.app).post("/api/v1/review-invitations/submit").send({
      token: purchase.token,
      rating: 4,
      body: "The plant arrived in good condition and has started growing new leaves.",
    }).expect(201);
    expect(submitted.body).toMatchObject({ submitted: true, productSlug: "house-plant" });
    const review = await first<ReviewRow>(`SELECT * FROM public."Review" WHERE "id"=$1`, [submitted.body.id]);
    expect(review).toMatchObject({ productId: purchase.product.id, orderItemId: purchase.orderItemId, rating: 4, published: false });
    expect(review?.customerName).toBe("Aisha Al-Mansoori");
    await request(purchase.app).post("/api/v1/review-invitations/submit").send({ token: purchase.token, rating: 5, body: "Another review for the same order item." }).expect(409);
  });

  it("rejects invalid, guessed, expired and revoked tokens, and rejects caller-supplied product or order bindings", async () => {
    const purchase = await createDeliveredPurchase();
    await request(purchase.app).post("/api/v1/review-invitations/inspect").send({ token: "a".repeat(43) }).expect(404);
    await request(purchase.app).post("/api/v1/review-invitations/submit").send({ token: purchase.token, productId: "another-product", rating: 5, body: "This should never be attached to a different product." }).expect(400);
    await request(purchase.app).post("/api/v1/review-invitations/submit").send({ token: purchase.token, orderItemId: "another-order-item", rating: 5, body: "This should never be attached to a different item." }).expect(400);

    // Test expiry by moving the real invite into the past; only one invitation is allowed per order item.
    await fixtureWrite(`UPDATE public."ReviewInvitation" SET "expiresAt"=$1 WHERE "id"=$2`, [new Date(Date.now() - 1000), purchase.invite.id]);
    await request(purchase.app).post("/api/v1/review-invitations/inspect").send({ token: purchase.token }).expect(410);

    await fixtureWrite(`UPDATE public."ReviewInvitation" SET "expiresAt"=$1,"revokedAt"=$2 WHERE "id"=$3`, [new Date(Date.now() + 60_000), new Date(), purchase.invite.id]);
    await request(purchase.app).post("/api/v1/review-invitations/inspect").send({ token: purchase.token }).expect(410);
  });

  it("sends the private invitation to the guest through the existing outbox without changing admin mail routing", async () => {
    const purchase = await createDeliveredPurchase();
    const job = await first<{ id: string; dedupeKey: string; recipient: string }>(
      `SELECT "id","dedupeKey","recipient" FROM public."NotificationOutbox" WHERE "eventType"='REVIEW_INVITE' AND "orderId"=$1`,
      [purchase.orderId],
    );
    if (!job) throw new Error("Review invitation outbox job missing");
    expect(job.recipient).toBe("aisha@example.com");
    await fixtureWrite(`UPDATE public."NotificationOutbox" SET "status"='PENDING',"nextAttemptAt"=$1 WHERE "id"=$2`, [new Date(Date.now() - 1000), job.id]);

    process.env.EMAIL_PROVIDER_API_KEY = "re_test_review_key";
    process.env.ORDER_NOTIFICATION_EMAIL = "admin@example.test";
    const calls: Array<{ url: string; headers: Record<string, string>; body: { to: string[]; html: string; text: string; subject: string } }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ id: "review-email-1" }), { status: 200 });
    }));
    try {
      expect(await deliverNotification(job.id)).toBe("sent");
    } finally {
      vi.unstubAllGlobals();
      process.env.EMAIL_PROVIDER_API_KEY = "";
      process.env.ORDER_NOTIFICATION_EMAIL = "";
    }
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.resend.com/emails");
    expect(calls[0].body.to).toEqual(["aisha@example.com"]);
    expect(job.dedupeKey).toBe(`review-batch:${purchase.invite.id}`);
    expect(calls[0].headers["Idempotency-Key"]).toBe(`qleaves-review-batch-${digest(job.dedupeKey)}`);
    expect(calls[0].body.html).toContain("How is your plant doing?");
    expect(calls[0].body.html).not.toContain("QLEAVES-ORDER");
    expect(calls[0].body.html).toContain("/review#token=");
    const sent = await first<{ status: string; recipient: string; sentAt: Date | null }>(
      `SELECT "status","recipient","sentAt" FROM public."NotificationOutbox" WHERE "id"=$1`, [job.id],
    );
    expect(sent).toMatchObject({ status: "SENT", recipient: "aisha@example.com" });
    expect(sent?.sentAt).toBeInstanceOf(Date);
  });

  it("rate-limits repeated unauthenticated review submissions", async () => {
    const app = createApp();
    const unknown = "b".repeat(43);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await request(app).post("/api/v1/review-invitations/submit").send({ token: unknown, rating: 5, body: "This token does not represent a purchased plant." }).expect(404);
    }
    const blocked = await request(app).post("/api/v1/review-invitations/submit").send({ token: unknown, rating: 5, body: "This token does not represent a purchased plant." }).expect(429);
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("revokes unused invitations if an order is moved back from delivered", async () => {
    const purchase = await createDeliveredPurchase();
    await purchase.admin.patch(`/api/v1/admin/orders/${purchase.orderId}/status`).send({ status: "PENDING" }).expect(200);
    const current = await first<{ revokedAt: Date | null }>(`SELECT "revokedAt" FROM public."ReviewInvitation" WHERE "id"=$1`, [purchase.invite.id]);
    expect(current?.revokedAt).toBeInstanceOf(Date);
    await request(purchase.app).post("/api/v1/review-invitations/inspect").send({ token: purchase.token }).expect(410);
  });

  it("calculates published product ratings and distribution without counting drafts", async () => {
    const purchase = await createDeliveredPurchase();
    const token2 = randomBytes(32).toString("base64url");
    const secondInvite = randomUUID();
    const secondItem = await fixtureWriteRow<OrderItemRow>(
      `INSERT INTO public."OrderItem" ("id","orderId","productId","productName","sku","unitPriceQar","quantity") VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [randomUUID(), purchase.orderId, purchase.product.id, purchase.product.name, purchase.product.sku, purchase.product.priceQar, 1],
    );
    await fixtureWrite(`INSERT INTO public."ReviewInvitation" ("id","orderItemId","tokenHash","tokenCipher","expiresAt","createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$6)`,
      [secondInvite, secondItem.id, digest(token2), "test-ciphertext", new Date(Date.now() + 86_400_000), new Date()]);
    await request(purchase.app).post("/api/v1/review-invitations/submit").send({ token: purchase.token, rating: 5, body: "A verified five-star review for this plant from my recent order." }).expect(201);
    await request(purchase.app).post("/api/v1/review-invitations/submit").send({ token: token2, rating: 3, body: "A verified three-star review with useful details about the plant." }).expect(201);
    await fixtureWrite(`UPDATE public."Review" SET "published"=true WHERE "orderItemId"=ANY($1::text[])`, [[purchase.orderItemId, secondItem.id]]);
    await fixtureWrite(`INSERT INTO public."Review" ("id","customerName","body","rating","productId","published","sortOrder","updatedAt")
      VALUES ($1,'Draft buyer','This unpublished review must not affect the product score.',2,$2,false,99,$3)`, [randomUUID(), purchase.product.id, new Date()]);
    // Both published ratings (including the 3-star review) count; the unpublished 2-star does not.
    const response = await request(purchase.app).get(`/api/v1/products/${purchase.product.id}/reviews`).expect(200);
    expect(response.body.summary).toMatchObject({ averageRating: 4, reviewCount: 2, distribution: { 1: 0, 2: 0, 3: 1, 4: 0, 5: 1 } });
    expect(response.body.items).toHaveLength(2);
    expect(response.body.items.every((item: { verifiedPurchase: boolean }) => item.verifiedPurchase)).toBe(true);
  });
});
