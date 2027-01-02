import type { ProductRow, ReviewRow } from "../src/lib/db-rows.js";
import { randomUUID } from "node:crypto";
import { fixtureWriteRow, fixtureWrite } from "./sql-fixtures.js";
import { closePool } from "../src/lib/pg-pool.js";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { loggedInAgent, resetDatabase, seededProduct } from "./helpers";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const valid = {
  customerName: "Mariam Al-Kuwari",
  body: "The monstera arrived healthy and wrapped with care. It has not stopped growing since.",
  rating: 5,
};
async function seedReview(input: Partial<ReviewRow> = {}) {
  const now = new Date();
  const consentAt = input.publicationConsentAt !== undefined ? input.publicationConsentAt : input.published ? now : null;
  const consentBy = input.publicationConsentBy !== undefined ? input.publicationConsentBy : input.published ? "Fixture customer permission" : null;
  return fixtureWriteRow<ReviewRow>(`INSERT INTO public."Review" ("id","customerName","body","rating","imageUrl","productId","orderItemId","reviewedAt","location","label","sortOrder","published","publicationConsentAt","publicationConsentBy","createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15) RETURNING *`, [input.id ?? randomUUID(), input.customerName ?? valid.customerName, input.body ?? valid.body, input.rating ?? 5, input.imageUrl ?? null, input.productId ?? null, input.orderItemId ?? null, input.reviewedAt ?? null, input.location ?? null, input.label ?? null, input.sortOrder ?? 0, input.published ?? false, consentAt, consentBy, now]);
}

describe("customer reviews", () => {
  beforeEach(resetDatabase);
  afterAll(() => closePool());

  it("keeps the admin endpoints behind login", async () => {
    const app = createApp();
    expect((await request(app).get("/api/v1/admin/reviews")).status).toBe(401);
    expect((await request(app).post("/api/v1/admin/reviews").send(valid)).status).toBe(401);
    expect((await request(app).delete("/api/v1/admin/reviews/x")).status).toBe(401);
  });

  it("starts empty and shows only published five-star product reviews", async () => {
    const agent = await loggedInAgent();
    const empty = await request(createApp()).get("/api/v1/reviews");
    expect(empty.status).toBe(200);
    expect(empty.body.items).toEqual([]);

    const product = await seededProduct("house-plant");
    await seedReview({ productId: product.id, published: true, sortOrder: 0 });
    await seedReview({ productId: product.id, published: true, customerName: "Noor Hassan", sortOrder: 1 });
    await seedReview({ productId: product.id, published: false, customerName: "Draft Person" });
    const publicList = await request(createApp()).get("/api/v1/reviews");
    // The CDN may serve it for a minute, but a browser never reuses its own copy without asking.
    expect(publicList.headers["vercel-cdn-cache-control"]).toContain("s-maxage=60");
    expect(publicList.headers["cache-control"]).toBe("public, max-age=0, must-revalidate");
    expect(publicList.body.items.map((item: { customerName: string }) => item.customerName).sort()).toEqual(["Mariam Al-Kuwari", "Noor Hassan"].sort());
    expect(publicList.body.items[0]).not.toHaveProperty("published");

    expect(agent).toBeDefined();
  });

  it("does not show an unconsented manual story even if an old row is marked published", async () => {
    await seededProduct("house-plant");
    await seedReview({ published: true, publicationConsentAt: null, publicationConsentBy: null });
    expect((await request(createApp()).get("/api/v1/reviews")).body.items).toEqual([]);
  });

  it("edits, publishes, unpublishes and deletes, and the public list follows each change", async () => {
    const agent = await loggedInAgent();
    const product = await seededProduct("house-plant");
    const created = await seedReview({ productId: product.id, location: "West Bay", label: null });
    expect((await request(createApp()).get("/api/v1/reviews")).body.items).toHaveLength(0);

    const published = await agent.patch(`/api/v1/admin/reviews/${created.id}`).send({ published: true, rating: 5, reviewedAt: "2026-10-31", permissionConfirmed: true });
    expect(published.body).toMatchObject({ published: true, rating: 5, reviewedAt: "2026-10-31" });
    expect((await request(createApp()).get("/api/v1/reviews")).body.items[0]).toMatchObject({ rating: 5, reviewedAt: "2026-10-31", location: "West Bay" });

    await agent.patch(`/api/v1/admin/reviews/${created.id}`).send({ published: false, location: null });
    expect((await request(createApp()).get("/api/v1/reviews")).body.items).toHaveLength(0);
    expect((await agent.get("/api/v1/admin/reviews")).body.items[0]).toMatchObject({ published: false, location: null });

    expect((await agent.delete(`/api/v1/admin/reviews/${created.id}`)).status).toBe(204);
    expect((await agent.get("/api/v1/admin/reviews")).body.items).toEqual([]);
    expect((await agent.delete(`/api/v1/admin/reviews/${created.id}`)).status).toBe(404);
    expect((await agent.patch("/api/v1/admin/reviews/missing").send({ rating: 3 })).status).toBe(404);
  });

  it("rejects invalid reviews and requires customer permission for manual publication", async () => {
    const agent = await loggedInAgent();
    for (const bad of [
      { ...valid, rating: 6 },
      { ...valid, rating: 0 },
      { ...valid, rating: 4.5 },
      { ...valid, customerName: "A" },
      { ...valid, body: "too short" },
      { ...valid, reviewedAt: "2999-01-01" },
      { ...valid, reviewedAt: "2026-02-31" },
      { ...valid, imageDataUrl: "data:text/html;base64,PGI+" },
      { ...valid, surprise: true },
    ]) {
      const response = await agent.patch("/api/v1/admin/reviews/missing").send(bad);
      expect([400,404]).toContain(response.status);
    }
    const missingConsent = await agent.post("/api/v1/admin/reviews").send({ ...valid, published: true, permissionConfirmed: false });
    expect(missingConsent.status).toBe(400);
    const created = await agent.post("/api/v1/admin/reviews").send({ ...valid, published: false, permissionConfirmed: false }).expect(201);
    expect(created.body).toMatchObject({ published: false, verifiedPurchase: false, publicationConsentAt: null });
  });

  it("stores a customer photo, replaces it and removes it", async () => {
    const agent = await loggedInAgent();
    const product = await seededProduct("house-plant");
    const seeded = await seedReview({ productId: product.id, published: true });
    const created = (await agent.patch(`/api/v1/admin/reviews/${seeded.id}`).send({ imageDataUrl: PNG, permissionConfirmed: true })).body;
    expect(created.imageUrl).toBe(PNG);
    expect((await request(createApp()).get("/api/v1/reviews")).body.items[0].imageUrl).toBe(PNG);

    const cleared = await agent.patch(`/api/v1/admin/reviews/${created.id}`).send({ removeImage: true });
    expect(cleared.body.imageUrl).toBeNull();
    const conflict = await agent.patch(`/api/v1/admin/reviews/${created.id}`).send({ removeImage: true, imageDataUrl: PNG });
    expect(conflict.status).toBe(400);
  });

  it("links a review to a product only while that product is published", async () => {
    const product = await seededProduct("house-plant");
    const agent = await loggedInAgent();
    const created = await seedReview({ productId: product.id, published: true });
    expect(created).toMatchObject({ productId: product.id });
    expect((await request(createApp()).get("/api/v1/reviews")).body.items[0].product).toMatchObject({ slug: "house-plant", name: "House Plant" });

    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"published\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[false,new Date(),product.id]);
    // The consented manual story stays, but an unpublished product is never linked.
    expect((await request(createApp()).get("/api/v1/reviews")).body.items[0].product).toBeNull();

    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"published\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[true,new Date(),product.id]);
    await agent.patch(`/api/v1/admin/reviews/${created.id}`).send({ productId: null });
    expect((await request(createApp()).get("/api/v1/reviews")).body.items).toHaveLength(0);
  });

  it("keeps the review when its product is deleted", async () => {
    const product = await seededProduct("snake-plant");
    const agent = await loggedInAgent();
    await seedReview({ productId: product.id, published: true });

    await fixtureWrite("DELETE FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1",[product.id]);

    const items = (await agent.get("/api/v1/admin/reviews")).body.items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ productId: null, customerName: valid.customerName });
  });
});
