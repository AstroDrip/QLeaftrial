import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closePool } from "../../src/lib/pg-pool.js";
import { first } from "../../src/lib/db-query.js";
import { createApp } from "../../src/app";
import { fixtureWrite } from "../sql-fixtures.js";
import { loggedInAgent, resetDatabase } from "../helpers";
import { createHash, createDecipheriv, randomUUID } from "node:crypto";
import { linkSigningKey } from "../../src/lib/rate-limit.js";
import { seededProduct, validOrder } from "../helpers";

async function createDeliveredPurchase(options?: { email?: string | null }) {
  const product = await seededProduct("house-plant");
  const app = createApp();
  const created = await request(app).post("/api/v1/orders").set("Idempotency-Key", `review-link-${randomUUID()}`)
    .send(validOrder({ items: [{ productId: product.id, quantity: 1 }], ...(options?.email === null ? { email: "" } : {}) })).expect(201);
  const admin = await loggedInAgent();
  await admin.patch(`/api/v1/admin/orders/${created.body.id}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
  await admin.patch(`/api/v1/admin/orders/${created.body.id}/status`).send({ status: "DELIVERED" }).expect(200);
  const invitation = await first<{ tokenCipher: string }>(`SELECT "tokenCipher" FROM public."OrderReviewInvitation" WHERE "orderId"=$1 AND "revokedAt" IS NULL`, [created.body.id]);
  return { app, admin, orderId: created.body.id as string, token: invitation ? reveal(invitation.tokenCipher) : null, product };
}

function reveal(cipher: string) {
  const [version, iv, tag, encrypted] = cipher.split(".");
  if (version !== "v1" || !iv || !tag || !encrypted) throw new Error("bad ciphertext");
  const decipher = createDecipheriv("aes-256-gcm", createHash("sha256").update(linkSigningKey()).digest(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, "base64url")), decipher.final()]).toString("utf8");
}

describe("admin WhatsApp review links", () => {
  beforeEach(resetDatabase);
  afterAll(() => closePool());

  it("requires authentication and a delivered order; response is no-store", async () => {
    const purchase = await createDeliveredPurchase({ email: null });
    await request(purchase.app).post(`/api/v1/admin/orders/${purchase.orderId}/review-link`).expect(401);
    const pendingProduct = await seededProduct("snake-plant");
    const pending = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `review-link-${randomUUID()}`).send(validOrder({ items: [{ productId: pendingProduct.id, quantity: 1 }] })).expect(201);
    const admin = await loggedInAgent();
    await admin.post(`/api/v1/admin/orders/${pending.body.id}/review-link`).expect(409);
    const response = await admin.post(`/api/v1/admin/orders/${purchase.orderId}/review-link`).expect(200);
    expect(response.headers["cache-control"]).toContain("no-store");
    expect(response.body).toMatchObject({ url: expect.stringContaining("/review#token="), expiresAt: expect.any(String) });
  });

  it("creates for a no-email delivery, reuses the link on repeat and triggers no invite outbox job", async () => {
    const purchase = await createDeliveredPurchase({ email: null });
    const firstLink = await purchase.admin.post(`/api/v1/admin/orders/${purchase.orderId}/review-link`).expect(200);
    const secondLink = await purchase.admin.post(`/api/v1/admin/orders/${purchase.orderId}/review-link`).expect(200);
    expect(secondLink.body).toEqual(firstLink.body);
    expect(await first<{ count: string }>(`SELECT count(*)::text AS count FROM public."OrderReviewInvitation" WHERE "orderId"=$1 AND "revokedAt" IS NULL`, [purchase.orderId])).toMatchObject({ count: "1" });
    expect(await first<{ count: string }>(`SELECT count(*)::text AS count FROM public."NotificationOutbox" WHERE "orderId"=$1 AND "eventType"='REVIEW_INVITE'`, [purchase.orderId])).toMatchObject({ count: "0" });
    const row = await first<{ expiresAt: Date }>(`SELECT "expiresAt" FROM public."OrderReviewInvitation" WHERE "orderId"=$1`, [purchase.orderId]);
    expect(new Date(row!.expiresAt).getTime() - Date.now()).toBeGreaterThan(179 * 86400000);
    expect(new Date(row!.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(180 * 86400000);
  });

  it("reuses the email-flow invitation and replaces expired or unreadable ciphertext safely", async () => {
    const purchase = await createDeliveredPurchase();
    const active = await purchase.admin.post(`/api/v1/admin/orders/${purchase.orderId}/review-link`).expect(200);
    expect(purchase.token).not.toBeNull();
    expect(active.body.url).toContain(encodeURIComponent(purchase.token!));
    await fixtureWrite(`UPDATE public."OrderReviewInvitation" SET "expiresAt"=$1 WHERE "orderId"=$2`, [new Date(Date.now() - 1000), purchase.orderId]);
    const renewed = await purchase.admin.post(`/api/v1/admin/orders/${purchase.orderId}/review-link`).expect(200);
    expect(renewed.body.url).not.toBe(active.body.url);
    await fixtureWrite(`UPDATE public."OrderReviewInvitation" SET "tokenCipher"='invalid' WHERE "orderId"=$1 AND "revokedAt" IS NULL`, [purchase.orderId]);
    const repaired = await purchase.admin.post(`/api/v1/admin/orders/${purchase.orderId}/review-link`).expect(200);
    expect(repaired.body.url).not.toBe(renewed.body.url);
    const token = new URL(repaired.body.url).hash.slice("#token=".length);
    expect(reveal((await first<{ tokenCipher: string }>(`SELECT "tokenCipher" FROM public."OrderReviewInvitation" WHERE "orderId"=$1 AND "revokedAt" IS NULL`, [purchase.orderId]))!.tokenCipher)).toBe(decodeURIComponent(token));
    await request(purchase.app).post("/api/v1/review-invitations/inspect").send({ token: decodeURIComponent(token) }).expect(200);
  });

  it("returns a conflict after submission and serializes concurrent link requests", async () => {
    const purchase = await createDeliveredPurchase({ email: null });
    const concurrent = await Promise.all(Array.from({ length: 4 }, () => purchase.admin.post(`/api/v1/admin/orders/${purchase.orderId}/review-link`)));
    expect(concurrent.map((response) => response.status)).toEqual([200, 200, 200, 200]);
    expect(new Set(concurrent.map((response) => response.body.url)).size).toBe(1);
    const token = new URL(concurrent[0].body.url).hash.slice("#token=".length);
    await request(purchase.app).post("/api/v1/review-invitations/submit").send({ token: decodeURIComponent(token), rating: 5, body: "Helpful review." }).expect(201);
    const response = await purchase.admin.post(`/api/v1/admin/orders/${purchase.orderId}/review-link`).expect(409);
    expect(response.body.error.code).toBe("REVIEW_ALREADY_SUBMITTED");
  });

  it("revokes a manual link when an order is reopened and creates a fresh invitation after redelivery", async () => {
    const purchase = await createDeliveredPurchase({ email: null });
    const firstLink = await purchase.admin.post(`/api/v1/admin/orders/${purchase.orderId}/review-link`).expect(200);
    const oldToken = decodeURIComponent(new URL(firstLink.body.url).hash.slice("#token=".length));
    await purchase.admin.patch(`/api/v1/admin/orders/${purchase.orderId}/status`).send({ status: "PENDING" }).expect(200);
    await request(purchase.app).post("/api/v1/review-invitations/inspect").send({ token: oldToken }).expect(410);
    await purchase.admin.patch(`/api/v1/admin/orders/${purchase.orderId}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
    await purchase.admin.patch(`/api/v1/admin/orders/${purchase.orderId}/status`).send({ status: "DELIVERED" }).expect(200);
    const secondLink = await purchase.admin.post(`/api/v1/admin/orders/${purchase.orderId}/review-link`).expect(200);
    expect(secondLink.body.url).not.toBe(firstLink.body.url);
    const token = decodeURIComponent(new URL(secondLink.body.url).hash.slice("#token=".length));
    await request(purchase.app).post("/api/v1/review-invitations/inspect").send({ token }).expect(200);
  });
});
