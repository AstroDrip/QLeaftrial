import { first, rows } from "../src/lib/db-query.js";
import type { ProductRow, ProductMediaRow } from "../src/lib/db-rows.js";
import { fixtureWriteRow, fixtureCount } from "./sql-fixtures.js";
import { closePool } from "../src/lib/pg-pool.js";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { loggedInAgent, resetDatabase, seededProduct } from "./helpers";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z2S8AAAAASUVORK5CYII=";

describe("admin product editing", () => {
  beforeEach(resetDatabase);
  afterAll(() => closePool());

  it("edits English details without touching Arabic copy", async () => {
    const product = await seededProduct("house-plant");
    const agent = await loggedInAgent();

    const response = await agent.patch(`/api/v1/admin/products/${product.id}`).send({
      name: "Rubber Plant",
      description: "A glossy, easy-care plant for bright rooms.",
      category: "Table tops",
      light: "Bright indirect",
    });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ name: "Rubber Plant", category: "Table tops", light: "Bright indirect" });
    const stored = await first<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[product.id]);
    expect(stored).toMatchObject({ name: "Rubber Plant", nameAr: product.nameAr, slug: "house-plant" });
  });

  it("rejects retired product fields without changing the product", async () => {
    const product = await seededProduct("house-plant");
    const agent = await loggedInAgent();
    for (const patch of [{ costPrice: 50 }, { compareAtPriceQar: 200 }, { potIncluded: true }, { placement: "indoor" }]) {
      expect((await agent.patch(`/api/v1/admin/products/${product.id}`).send(patch)).status).toBe(400);
    }
    expect(await first<ProductRow>('SELECT * FROM public."Product" WHERE id=$1', [product.id])).toEqual(product);
  });

  it("clears light needs for non-plant products", async () => {
    const product = await seededProduct("house-plant");
    const agent = await loggedInAgent();

    const response = await agent.patch(`/api/v1/admin/products/${product.id}`).send({ light: null });

    expect(response.status).toBe(200);
    expect(response.body.light).toBeNull();
    const filters = await request(createApp()).get("/api/v1/products/filters");
    expect(filters.body.lights).not.toContain(null);
  });

  it("rejects blank English names", async () => {
    const product = await seededProduct("house-plant");
    const agent = await loggedInAgent();

    const response = await agent.patch(`/api/v1/admin/products/${product.id}`).send({ name: " " });

    expect(response.status).toBe(400);
  });

  it("replaces a product's photos", async () => {
    const product = await seededProduct("house-plant");
    const agent = await loggedInAgent();

    const response = await agent.put(`/api/v1/admin/products/${product.id}/images`).send({
      imageDataUrl: PNG,
      imageAltText: "Rubber plant in a white pot",
    });

    expect(response.status).toBe(200);
    expect(response.body.image).toEqual({ url: PNG, altText: "Rubber plant in a white pot" });
    const media = await rows<ProductMediaRow>("SELECT * FROM public.\"ProductMedia\" WHERE \"productId\" IS NOT DISTINCT FROM $1",[product.id]);
    expect(media).toHaveLength(1);
  });

  it("requires a login and an existing product to replace photos", async () => {
    const anonymous = await request(createApp()).put("/api/v1/admin/products/x/images").send({ imageDataUrl: PNG, imageAltText: "Plant" });
    expect(anonymous.status).toBe(401);

    const agent = await loggedInAgent();
    const missing = await agent.put("/api/v1/admin/products/missing/images").send({ imageDataUrl: PNG, imageAltText: "Plant" });
    expect(missing.status).toBe(404);
  });
});

describe("catalogue filters for large catalogues", () => {
  beforeEach(resetDatabase);
  afterAll(() => closePool());

  it("filters by price range and counts published products per category", async () => {
    const product = await seededProduct("house-plant");
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"priceQar\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[0,new Date(),product.id]);

    const priced = await request(createApp()).get("/api/v1/products?minPrice=100&maxPrice=200");
    expect(priced.status).toBe(200);
    expect(priced.body.items.length).toBeGreaterThan(0);
    for (const item of priced.body.items) {
      expect(item.priceQar).toBeGreaterThanOrEqual(100);
      expect(item.priceQar).toBeLessThanOrEqual(200);
    }

    expect(priced.body.items.map((item: { slug: string }) => item.slug)).not.toContain("house-plant");
    const unpriced = await request(createApp()).get("/api/v1/products/house-plant").expect(200);
    expect(unpriced.body).toMatchObject({ slug: "house-plant", priceQar: 0 });
    expect(unpriced.body).not.toHaveProperty("inStock");

    const filters = await request(createApp()).get("/api/v1/products/filters");
    const total = filters.body.totalProducts;
    expect(total).toBe(await fixtureCount("SELECT count(*) FROM public.\"Product\" WHERE \"published\" IS NOT DISTINCT FROM $1",[true]));
  });
});
