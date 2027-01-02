import { randomUUID } from "node:crypto";
import type { ProductRow, ReviewRow } from "../../src/lib/db-rows.js";
import { first } from "../../src/lib/db-query.js";
import { fixtureWriteRow, fixtureWrite } from "../sql-fixtures.js";
import { closePool } from "../../src/lib/pg-pool.js";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { loggedInAgent, resetDatabase, seededProduct, validOrder } from "../helpers";

const validBody = "The plant arrived healthy, carefully wrapped and is growing new leaves.";

async function addReview(input: {
  productId?: string | null;
  orderItemId?: string | null;
  rating?: number;
  published?: boolean;
  reviewedAt?: Date | null;
  customerName?: string;
  body?: string;
  permissionConfirmed?: boolean;
}) {
  const id = randomUUID();
  const consentAt = input.published !== false && input.permissionConfirmed !== false ? new Date() : null;
  return fixtureWriteRow<ReviewRow>(
    `INSERT INTO public."Review" ("id","customerName","body","rating","imageUrl","productId","orderItemId","reviewedAt","location","label","sortOrder","published","publicationConsentAt","publicationConsentBy","updatedAt")
     VALUES ($1,$2,$3,$4,NULL,$5,$6,$7,NULL,NULL,0,$8,$9,$10,$11) RETURNING *`,
    [id, input.customerName ?? `Customer ${id.slice(0, 8)}`, input.body ?? validBody, input.rating ?? 5, input.productId ?? null, input.orderItemId ?? null, input.reviewedAt ?? new Date(), input.published ?? true, consentAt, consentAt ? "Fixture customer permission" : null, new Date()],
  );
}

describe("customer product reviews and Customer Stories moderation", () => {
  beforeEach(resetDatabase);
  afterAll(() => closePool());

  it("keeps all moderation operations behind admin authentication", async () => {
    const app = createApp();
    expect((await request(app).get("/api/v1/admin/reviews")).status).toBe(401);
    expect((await request(app).post("/api/v1/admin/reviews").send({ rating: 5 })).status).toBe(401);
    expect((await request(app).patch("/api/v1/admin/reviews/missing").send({ published: false })).status).toBe(401);
    expect((await request(app).delete("/api/v1/admin/reviews/missing")).status).toBe(401);
  });

  it("automatically limits Customer Stories to the latest 12 published five-star product reviews", async () => {
    const product = await seededProduct("house-plant");
    const hiddenProduct = await seededProduct("snake-plant");
    const app = createApp();

    const eligible = await addReview({ productId: product.id, rating: 5, published: true, reviewedAt: new Date("2026-09-01T10:00:00Z"), customerName: "Eligible customer" });
    await addReview({ productId: product.id, rating: 4, published: true, reviewedAt: new Date("2026-12-17T11:00:00Z"), customerName: "Four star customer" });
    await addReview({ productId: null, rating: 5, published: true, customerName: "No product customer" });
    await addReview({ productId: product.id, rating: 5, published: false, customerName: "Unpublished customer" });
    await addReview({ productId: hiddenProduct.id, rating: 5, published: true, customerName: "Hidden product customer" });
    await fixtureWriteRow<ProductRow>(`UPDATE public."Product" SET "published"=false,"updatedAt"=$1 WHERE "id"=$2 RETURNING *`, [new Date(), hiddenProduct.id]);

    for (let index = 0; index < 13; index += 1) {
      await addReview({ productId: product.id, rating: 5, published: true, reviewedAt: new Date(Date.UTC(2026, 10, 1 + index)), customerName: `Recent ${index}` });
    }
    const response = await request(app).get("/api/v1/reviews").expect(200);
    expect(response.body.items).toHaveLength(12);
    expect(response.body.items.every((item: { rating: number; product: unknown }) => item.rating === 5 && item.product !== null)).toBe(true);
    expect(response.body.items.map((item: { customerName: string }) => item.customerName)).not.toContain("Eligible customer");
    expect(response.body.items.map((item: { customerName: string }) => item.customerName)).not.toContain("Four star customer");
    expect(response.body.items.map((item: { customerName: string }) => item.customerName)).not.toContain("No product customer");
    expect(response.body.items.map((item: { customerName: string }) => item.customerName)).not.toContain("Unpublished customer");
    expect(response.body.items.map((item: { customerName: string }) => item.customerName)).not.toContain("Hidden product customer");
    expect(response.body.items[0].customerName).toBe("Recent 12");
    expect((await request(app).get(`/api/v1/products/${product.id}/reviews`)).body.summary.reviewCount).toBe(15);
    expect(eligible.productId).toBe(product.id);
  });

  it("removes a five-star review from Customer Stories when moderated below five stars but keeps it in product reviews", async () => {
    const product = await seededProduct("house-plant");
    // The five-star rule applies to verified, order-linked reviews. Manual stories are curated by consent at any rating.
    const order = await request(createApp()).post("/api/v1/orders")
      .set("Idempotency-Key", `five-star-rule-${randomUUID()}`)
      .send(validOrder({ items: [{ productId: product.id, quantity: 1 }] })).expect(201);
    const item = await first<{ id: string }>(`SELECT "id" FROM public."OrderItem" WHERE "orderId"=$1 LIMIT 1`, [order.body.id]);
    const review = await addReview({ productId: product.id, orderItemId: item!.id, rating: 5, published: true });
    const admin = await loggedInAgent();
    const app = createApp();

    expect((await request(app).get("/api/v1/reviews")).body.items).toHaveLength(1);
    const edited = await admin.patch(`/api/v1/admin/reviews/${review.id}`).send({ rating: 4 }).expect(200);
    expect(edited.body).toMatchObject({ rating: 4, published: true });
    expect((await request(app).get("/api/v1/reviews")).body.items).toHaveLength(0);

    const productFeed = await request(app).get(`/api/v1/products/${product.id}/reviews`).expect(200);
    expect(productFeed.body.summary).toMatchObject({ averageRating: 4, reviewCount: 1, distribution: { 4: 1 } });
  });

  it("publishes and unpublishes customer reviews through one moderation state", async () => {
    const product = await seededProduct("house-plant");
    const review = await addReview({ productId: product.id, rating: 5, published: false });
    const admin = await loggedInAgent();
    const app = createApp();

    expect((await request(app).get("/api/v1/reviews")).body.items).toHaveLength(0);
    expect((await request(app).get(`/api/v1/products/${product.id}/reviews`)).body.summary.reviewCount).toBe(0);
    await admin.patch(`/api/v1/admin/reviews/${review.id}`).send({ published: true, permissionConfirmed: true }).expect(200);
    expect((await request(app).get("/api/v1/reviews")).body.items).toHaveLength(1);
    expect((await request(app).get(`/api/v1/products/${product.id}/reviews`)).body.summary.reviewCount).toBe(1);
    await admin.patch(`/api/v1/admin/reviews/${review.id}`).send({ published: false }).expect(200);
    expect((await request(app).get("/api/v1/reviews")).body.items).toHaveLength(0);
    expect((await request(app).get(`/api/v1/products/${product.id}/reviews`)).body.summary.reviewCount).toBe(0);
  });

  it("creates manual Customer Stories only with permission and keeps them unpublished by default", async () => {
    const admin = await loggedInAgent();
    const denied = await admin.post("/api/v1/admin/reviews").send({ customerName: "Manual story", body: validBody, rating: 5, published: true, permissionConfirmed: false });
    expect(denied.status).toBe(400);
    const created = await admin.post("/api/v1/admin/reviews").send({
      customerName: "Manual story",
      body: validBody,
      rating: 4,
      permissionConfirmed: false,
    }).expect(201);
    expect(created.body).toMatchObject({ customerName: "Manual story", rating: 4, published: false, verifiedPurchase: false, publicationConsentAt: null });
    const published = await admin.patch(`/api/v1/admin/reviews/${created.body.id}`).send({ published: true }).expect(409);
    expect(published.body.error.code).toBe("CUSTOMER_PERMISSION_REQUIRED");
    await admin.patch(`/api/v1/admin/reviews/${created.body.id}`).send({ published: true, permissionConfirmed: true }).expect(200);
    expect((await request(createApp()).get("/api/v1/reviews")).body.items).toEqual([expect.objectContaining({ customerName: "Manual story" })]);
    const second = await admin.post("/api/v1/admin/reviews").send({ customerName: "Second story", body: validBody, rating: 3, permissionConfirmed: false }).expect(201);
    await admin.post(`/api/v1/admin/reviews/${second.body.id}/move`).send({ direction: "up" }).expect(204);
    expect((await admin.get("/api/v1/admin/reviews")).body.items.slice(0, 2).map((entry: { id: string }) => entry.id)).toEqual([second.body.id, created.body.id]);
  });

  it("protects verified review product binding and exposes verification status to moderation", async () => {
    const product = await seededProduct("house-plant");
    const otherProduct = await seededProduct("snake-plant");
    const order = await request(createApp()).post("/api/v1/orders")
      .set("Idempotency-Key", `review-admin-lock-${randomUUID()}`)
      .send(validOrder({ items: [{ productId: product.id, quantity: 1 }] })).expect(201);
    const item = await first<{ id: string }>(`SELECT "id" FROM public."OrderItem" WHERE "orderId"=$1 LIMIT 1`, [order.body.id]);
    expect(item).not.toBeNull();
    const review = await addReview({ productId: product.id, orderItemId: item!.id, rating: 4, published: false });
    const admin = await loggedInAgent();

    const adminList = await admin.get("/api/v1/admin/reviews").expect(200);
    expect(adminList.body.items.find((entry: { id: string }) => entry.id === review.id)).toMatchObject({
      productId: product.id,
      orderItemId: item!.id,
      verifiedPurchase: true,
    });
    const reassignment = await admin.patch(`/api/v1/admin/reviews/${review.id}`).send({ productId: otherProduct.id });
    expect(reassignment.status).toBe(409);
    expect(reassignment.body.error.code).toBe("VERIFIED_REVIEW_PRODUCT_LOCKED");
    const moderation = await admin.patch(`/api/v1/admin/reviews/${review.id}`).send({ published: true, rating: 3 }).expect(200);
    expect(moderation.body).toMatchObject({ productId: product.id, verifiedPurchase: true, rating: 3, published: true });
  });

  it("preserves historical review records if the associated product is deleted", async () => {
    const product = await seededProduct("snake-plant");
    const review = await addReview({ productId: product.id, rating: 5, published: true });
    await fixtureWrite(`DELETE FROM public."Product" WHERE "id"=$1`, [product.id]);
    const admin = await loggedInAgent();
    const retained = await admin.get("/api/v1/admin/reviews").expect(200);
    expect(retained.body.items.find((item: { id: string }) => item.id === review.id)).toMatchObject({ id: review.id, productId: null });
    // A consented manual story does not depend on a product: it stays, with no product link.
    expect((await request(createApp()).get("/api/v1/reviews")).body.items).toEqual([expect.objectContaining({ id: review.id, product: null })]);
  });

  it("shares one order-level Review across all associated products without duplicating stories or double-counting", async () => {
    const p1 = await seededProduct("house-plant");
    const p2 = await seededProduct("snake-plant");
    const admin = await loggedInAgent();
    const app = createApp();

    const order = await request(app).post("/api/v1/orders")
      .set("Idempotency-Key", `multi-story-${randomUUID()}`)
      .send(validOrder({ items: [{ productId: p1.id, quantity: 2 }, { productId: p2.id, quantity: 1 }] })).expect(201);
    await admin.patch(`/api/v1/admin/orders/${order.body.id}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
    await admin.patch(`/api/v1/admin/orders/${order.body.id}/status`).send({ status: "DELIVERED" }).expect(200);

    const review = await fixtureWriteRow<ReviewRow>(
      `INSERT INTO public."Review" ("id","customerName","body","rating","imageUrl","productId","orderItemId","orderId","reviewedAt","published","sortOrder","updatedAt")
       VALUES ($1,'Multi Buyer',$2,5,NULL,NULL,NULL,$3,$4,true,0,$4) RETURNING *`,
      [randomUUID(), validBody, order.body.id, new Date()],
    );
    await fixtureWrite(`INSERT INTO public."ReviewProduct" ("reviewId","productId") VALUES ($1,$2),($1,$3)`, [review.id, p1.id, p2.id]);

    for (const product of [p1, p2]) {
      const feed = await request(app).get(`/api/v1/products/${product.id}/reviews`).expect(200);
      expect(feed.body.summary).toMatchObject({ averageRating: 5, reviewCount: 1, distribution: { 5: 1 } });
      expect(feed.body.items).toHaveLength(1);
      expect(feed.body.items[0]).toMatchObject({ id: review.id, verifiedPurchase: true });
    }

    const stories = await request(app).get("/api/v1/reviews").expect(200);
    expect(stories.body.items.filter((item: { id: string }) => item.id === review.id)).toHaveLength(1);
    expect(stories.body.items[0].products).toHaveLength(2);

    await admin.patch(`/api/v1/admin/reviews/${review.id}`).send({ rating: 4 }).expect(200);
    for (const product of [p1, p2]) {
      const feed = await request(app).get(`/api/v1/products/${product.id}/reviews`).expect(200);
      expect(feed.body.summary).toMatchObject({ averageRating: 4, reviewCount: 1, distribution: { 4: 1 } });
    }
  });
});
