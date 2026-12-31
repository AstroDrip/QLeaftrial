import { createHash, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closePool } from "../../src/lib/pg-pool.js";
import { linkSigningKey } from "../../src/lib/rate-limit.js";
import { deliverNotification } from "../../src/modules/notifications/outbox.js";
import { first, rows } from "../../src/lib/db-query.js";
import type { OrderItemRow, ReviewProductRow, ReviewRow } from "../../src/lib/db-rows.js";
import { createApp } from "../../src/app";
import { fixtureWrite, fixtureWriteRow } from "../sql-fixtures.js";
import { loggedInAgent, resetDatabase, seededProduct, validOrder } from "../helpers";

const digest = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");
const key = () => createHash("sha256").update(linkSigningKey(), "utf8").digest();
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function revealCiphertext(value: string): string {
  const [version, iv, tag, ciphertext] = value.split(".");
  if (version !== "v1" || !iv || !tag || !ciphertext) throw new Error("Invalid test invitation ciphertext");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
}

async function createDeliveredPurchase(options?: { count?: number; email?: string | null }) {
  const count = options?.count ?? 1;
  await seededProduct("house-plant");
  const products = await rows<{ id: string; slug: string; name: string }>(
    `SELECT "id","slug","name" FROM public."Product" WHERE "published" AND "priceQar">0 ORDER BY "slug" ASC LIMIT $1`,
    [count],
  );
  expect(products).toHaveLength(count);
  const app = createApp();
  const payload = validOrder({
    items: products.map((product, index) => ({ productId: product.id, quantity: index === 0 ? 2 : 1 })),
    ...(options?.email === null ? { email: "" } : options?.email !== undefined ? { email: options.email } : {}),
  });
  const created = await request(app).post("/api/v1/orders")
    .set("Idempotency-Key", `review-test-${randomUUID()}`)
    .send(payload);
  expect(created.status).toBe(201);
  const admin = await loggedInAgent();
  await admin.patch(`/api/v1/admin/orders/${created.body.id}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
  await admin.patch(`/api/v1/admin/orders/${created.body.id}/status`).send({ status: "DELIVERED" }).expect(200);
  const invite = await first<{ id: string; orderId: string; tokenHash: string; tokenCipher: string; expiresAt: Date; submittedAt: Date | null; revokedAt: Date | null }>(
    `SELECT * FROM public."OrderReviewInvitation" WHERE "orderId"=$1 AND "revokedAt" IS NULL`,
    [created.body.id],
  );
  return {
    products,
    app,
    admin,
    orderId: created.body.id as string,
    invite,
    token: invite ? revealCiphertext(invite.tokenCipher) : null,
  };
}

describe("order-level review invitations", () => {
  beforeEach(async () => {
    delete process.env.EMAIL_PROVIDER_API_KEY;
    delete process.env.ORDER_NOTIFICATION_EMAIL;
    await resetDatabase();
  });
  afterAll(() => closePool());

  it("creates one order-level invitation and one REVIEW_INVITE job on delivery, and skips customer invite when email is NULL", async () => {
    const p1 = await seededProduct("house-plant");
    const p2 = await seededProduct("snake-plant");
    const created = await request(createApp()).post("/api/v1/orders")
      .set("Idempotency-Key", `review-test-${randomUUID()}`)
      .send(validOrder({ items: [{ productId: p1.id, quantity: 1 }, { productId: p2.id, quantity: 2 }] })).expect(201);
    expect(await first<{ count: string }>(`SELECT count(*)::text AS count FROM public."OrderReviewInvitation"`)).toMatchObject({ count: "0" });

    const admin = await loggedInAgent();
    await admin.patch(`/api/v1/admin/orders/${created.body.id}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
    await admin.patch(`/api/v1/admin/orders/${created.body.id}/status`).send({ status: "DELIVERED" }).expect(200);
    expect(await first<{ count: string }>(`SELECT count(*)::text AS count FROM public."OrderReviewInvitation"`)).toMatchObject({ count: "1" });
    expect(await rows(`SELECT "eventType","status" FROM public."NotificationOutbox" WHERE "eventType"='REVIEW_INVITE'`)).toEqual([
      { eventType: "REVIEW_INVITE", status: "DISABLED" },
    ]);

    const noEmail = await createDeliveredPurchase({ count: 1, email: null });
    expect(noEmail.invite).toBeNull();
    expect(await rows(`SELECT "eventType" FROM public."NotificationOutbox" WHERE "orderId"=$1`, [noEmail.orderId]))
      .toEqual(expect.arrayContaining([expect.objectContaining({ eventType: "ORDER_CREATED" })]));
    expect(await rows(`SELECT "eventType" FROM public."NotificationOutbox" WHERE "orderId"=$1 AND "eventType"='REVIEW_INVITE'`, [noEmail.orderId]))
      .toHaveLength(0);
  });

  it("inspects all distinct purchased plants without exposing internal IDs and submits one Review linked to all of them", async () => {
    const purchase = await createDeliveredPurchase({ count: 3 });
    const inspected = await request(purchase.app).post("/api/v1/review-invitations/inspect").send({ token: purchase.token }).expect(200);
    expect(inspected.body.products).toHaveLength(3);
    expect(inspected.body.products).toContainEqual(expect.objectContaining({ slug: purchase.products[0].slug, name: purchase.products[0].name, quantity: 2 }));
    expect(inspected.body).not.toHaveProperty("orderId");
    expect(inspected.body).not.toHaveProperty("orderNumber");
    expect(inspected.body).not.toHaveProperty("email");
    expect(inspected.body).not.toHaveProperty("tokenHash");
    expect(inspected.body).not.toHaveProperty("tokenCipher");

    const submitted = await request(purchase.app).post("/api/v1/review-invitations/submit").send({
      token: purchase.token,
      rating: 4,
      body: "All three plants arrived in great condition and settled in well.",
    }).expect(201);
    expect(submitted.body).toEqual({ id: expect.any(String), submitted: true });

    const review = await first<ReviewRow>(`SELECT * FROM public."Review" WHERE "id"=$1`, [submitted.body.id]);
    expect(review).toMatchObject({ orderId: purchase.orderId, productId: null, orderItemId: null, rating: 4, published: false });
    const links = await rows<ReviewProductRow>(`SELECT * FROM public."ReviewProduct" WHERE "reviewId"=$1`, [submitted.body.id]);
    expect(links.map((entry) => entry.productId).sort()).toEqual(purchase.products.map((product) => product.id).sort());

    await request(purchase.app).post("/api/v1/review-invitations/submit").send({
      token: purchase.token,
      rating: 5,
      body: "Second submission for the same order must be rejected.",
    }).expect(409);
  });

  it("allows only one of two concurrent submissions for the same order invitation", async () => {
    const purchase = await createDeliveredPurchase({ count: 2 });
    const submit = () => request(purchase.app).post("/api/v1/review-invitations/submit").send({
      token: purchase.token,
      rating: 5,
      body: "Only one review row may be created for this delivered order.",
    });
    const responses = await Promise.all([submit(), submit()]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(await first<{ count: string }>(`SELECT count(*)::text AS count FROM public."Review" WHERE "orderId"=$1`, [purchase.orderId])).toMatchObject({ count: "1" });
  });

  it("accepts an optional image and rejects invalid rating or review text without consuming the invitation", async () => {
    const purchase = await createDeliveredPurchase();
    await request(purchase.app).post("/api/v1/review-invitations/submit").send({
      token: purchase.token,
      rating: 0,
      body: "A valid length review that must still fail for rating.",
    }).expect(400);
    await request(purchase.app).post("/api/v1/review-invitations/submit").send({
      token: purchase.token,
      rating: 5,
      body: "too short",
    }).expect(400);
    expect((await first<{ submittedAt: Date | null }>(`SELECT "submittedAt" FROM public."OrderReviewInvitation" WHERE "id"=$1`, [purchase.invite!.id]))?.submittedAt).toBeNull();

    const submitted = await request(purchase.app).post("/api/v1/review-invitations/submit").send({
      token: purchase.token,
      rating: 5,
      body: "The plant arrived in excellent condition and has settled in well.",
      imageDataUrl: PNG,
    }).expect(201);
    const review = await first<ReviewRow>(`SELECT * FROM public."Review" WHERE "id"=$1`, [submitted.body.id]);
    expect(review).toMatchObject({ rating: 5, published: false, imageUrl: PNG });
  });

  it("revokes unused invitations on re-open, creates a fresh token on re-delivery, and does not re-invite after submission", async () => {
    const purchase = await createDeliveredPurchase({ count: 2 });
    const firstInvite = purchase.invite!;
    const firstToken = purchase.token!;
    const oldJob = await first<{ id: string }>(
      `SELECT "id" FROM public."NotificationOutbox" WHERE "eventType"='REVIEW_INVITE' AND "orderId"=$1`,
      [purchase.orderId],
    );

    await purchase.admin.patch(`/api/v1/admin/orders/${purchase.orderId}/status`).send({ status: "PENDING" }).expect(200);
    const revoked = await first<{ revokedAt: Date | null }>(`SELECT "revokedAt" FROM public."OrderReviewInvitation" WHERE "id"=$1`, [firstInvite.id]);
    expect(revoked?.revokedAt).toBeInstanceOf(Date);
    await request(purchase.app).post("/api/v1/review-invitations/inspect").send({ token: firstToken }).expect(410);

    await purchase.admin.patch(`/api/v1/admin/orders/${purchase.orderId}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
    await purchase.admin.patch(`/api/v1/admin/orders/${purchase.orderId}/status`).send({ status: "DELIVERED" }).expect(200);
    const secondInvite = await first<{ id: string; tokenCipher: string }>(
      `SELECT "id","tokenCipher" FROM public."OrderReviewInvitation" WHERE "orderId"=$1 AND "revokedAt" IS NULL`,
      [purchase.orderId],
    );
    expect(secondInvite).not.toBeNull();
    expect(secondInvite!.id).not.toBe(firstInvite.id);
    const secondToken = revealCiphertext(secondInvite!.tokenCipher);
    expect(secondToken).not.toBe(firstToken);

    // Old outbox job must no-op and never send the newly created token.
    await fixtureWrite(`UPDATE public."NotificationOutbox" SET "status"='PENDING',"nextAttemptAt"=$1 WHERE "id"=$2`, [new Date(Date.now() - 60_000), oldJob!.id]);
    process.env.EMAIL_PROVIDER_API_KEY = "re_test_review_key";
    process.env.ORDER_NOTIFICATION_EMAIL = "admin@example.test";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    try {
      expect(await deliverNotification(oldJob!.id)).toBe("sent");
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      delete process.env.EMAIL_PROVIDER_API_KEY;
      delete process.env.ORDER_NOTIFICATION_EMAIL;
    }

    await request(purchase.app).post("/api/v1/review-invitations/submit").send({
      token: secondToken,
      rating: 5,
      body: "Submitted using the fresh invitation after re-delivery.",
    }).expect(201);

    await purchase.admin.patch(`/api/v1/admin/orders/${purchase.orderId}/status`).send({ status: "PENDING" }).expect(200);
    await purchase.admin.patch(`/api/v1/admin/orders/${purchase.orderId}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
    await purchase.admin.patch(`/api/v1/admin/orders/${purchase.orderId}/status`).send({ status: "DELIVERED" }).expect(200);
    expect(await first<{ count: string }>(`SELECT count(*)::text AS count FROM public."OrderReviewInvitation" WHERE "orderId"=$1`, [purchase.orderId])).toMatchObject({ count: "2" });
  });

  it("sends one order-level email with one CTA link", async () => {
    const purchase = await createDeliveredPurchase({ count: 2 });
    const job = await first<{ id: string; dedupeKey: string; recipient: string }>(
      `SELECT "id","dedupeKey","recipient" FROM public."NotificationOutbox" WHERE "eventType"='REVIEW_INVITE' AND "orderId"=$1`,
      [purchase.orderId],
    );
    expect(job?.dedupeKey).toBe(`order-review-invitation:${purchase.invite!.id}`);
    await fixtureWrite(`UPDATE public."NotificationOutbox" SET "status"='PENDING',"nextAttemptAt"=$1 WHERE "id"=$2`, [new Date(Date.now() - 60_000), job!.id]);

    process.env.EMAIL_PROVIDER_API_KEY = "re_test_review_key";
    process.env.ORDER_NOTIFICATION_EMAIL = "admin@example.test";
    const calls: Array<{ headers: Record<string, string>; body: { to: string[]; html: string; text: string; subject: string } }> = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      calls.push({ headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ id: "review-email-1" }), { status: 200 });
    }));
    try {
      expect(await deliverNotification(job!.id)).toBe("sent");
    } finally {
      vi.unstubAllGlobals();
      delete process.env.EMAIL_PROVIDER_API_KEY;
      delete process.env.ORDER_NOTIFICATION_EMAIL;
    }
    expect(calls).toHaveLength(1);
    expect(calls[0].body.to).toEqual(["aisha@example.com"]);
    expect(calls[0].headers["Idempotency-Key"]).toBe(`qleaves-${job!.dedupeKey}`);
    expect(calls[0].body.html.match(/\/review#token=/g)).toHaveLength(1);
    expect(calls[0].body.html).toContain(purchase.products[0].name);
    expect(calls[0].body.html).toContain(purchase.products[1].name);

  });

  it("rejects caller-supplied bindings and expired tokens", async () => {
    const purchase = await createDeliveredPurchase();
    await request(purchase.app).post("/api/v1/review-invitations/inspect").send({ token: "a".repeat(43) }).expect(404);
    await request(purchase.app).post("/api/v1/review-invitations/submit").send({ token: purchase.token, productId: "another-product", rating: 5, body: "Caller-supplied productId must be rejected." }).expect(400);
    await request(purchase.app).post("/api/v1/review-invitations/submit").send({ token: purchase.token, orderId: "another-order", rating: 5, body: "Caller-supplied orderId must be rejected." }).expect(400);

    await fixtureWrite(`UPDATE public."OrderReviewInvitation" SET "expiresAt"=$1 WHERE "id"=$2`, [new Date(Date.now() - 1000), purchase.invite!.id]);
    await request(purchase.app).post("/api/v1/review-invitations/inspect").send({ token: purchase.token }).expect(410);
  });
});
