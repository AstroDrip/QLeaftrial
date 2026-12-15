import { first } from "../src/lib/db-query.js";
import type { ProductRow, AdminAuditLogRow, AdminUserRow } from "../src/lib/db-rows.js";
import { fixtureWriteRow, requireRow, fixtureCount, attachOne, withMedia, fixtureWrite, attachOptional } from "./sql-fixtures.js";
import { closePool } from "../src/lib/pg-pool.js";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { loggedInAgent, resetDatabase, seededProduct, validOrder } from "./helpers";

describe("admin product management", () => {
  beforeEach(resetDatabase);
  afterAll(() => closePool());

  it("rejects anonymous product management requests", async () => {
    const response = await request(createApp()).get("/api/v1/admin/products");

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("AUTHENTICATION_REQUIRED");
  });

  it("lists persisted integer prices for an authenticated admin", async () => {
    const agent = await loggedInAgent();
    const response = await agent.get("/api/v1/admin/products");

    expect(response.status).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.body.items).toContainEqual(
      expect.objectContaining({
        slug: "house-plant",
        name: "House Plant",
        priceQar: 180,
      }),
    );
  });

  it("returns saved category priority in the admin list and combines completeness filters with search", async () => {
    const product = await seededProduct("house-plant");
    const agent = await loggedInAgent();
    expect((await agent.put(`/api/v1/admin/product-category/${product.id}`).send({ slug: "indoor-premium", ownerPriority: true, sortOrder: 0 })).status).toBe(200);
    const list = await agent.get("/api/v1/admin/products?page=1&q=House");
    expect(list.status).toBe(200);
    expect(list.body.items).toContainEqual(expect.objectContaining({ id: product.id, assignedCategory: "indoor-premium", categorySortOrder: 0, categoryOwnerPriority: true }));
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"nameAr\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[null,new Date(),product.id]);
    const matching = await agent.get("/api/v1/admin/products?page=1&view=missing-arabic&q=House");
    expect(matching.status).toBe(200);
    expect(matching.body.items).toContainEqual(expect.objectContaining({ id: product.id }));
    const missing = await agent.get("/api/v1/admin/products?page=1&view=missing-arabic&q=unlikely-match-98765");
    expect(missing.status).toBe(200);
    expect(missing.body.items).toEqual([]);
    const uncategorized = await agent.get("/api/v1/admin/products?page=1&view=uncategorized&q=House");
    expect(uncategorized.status).toBe(200);
    expect(uncategorized.body.items).not.toContainEqual(expect.objectContaining({ id: product.id }));
  });

  it("persists an integer price and exposes it publicly", async () => {
    const product = await seededProduct("house-plant");
    const agent = await loggedInAgent();

    const updated = await agent
      .patch(`/api/v1/admin/products/${product.id}`)
      .send({ priceQar: 215 });

    expect(updated.status).toBe(200);
    expect(updated.body).toEqual(
      expect.objectContaining({ id: product.id, priceQar: 215 }),
    );
    expect(await first<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[product.id]))
      .toMatchObject({ priceQar: 215 });
    const audit = await requireRow<AdminAuditLogRow>("SELECT * FROM public.\"AdminAuditLog\" WHERE \"action\" IS NOT DISTINCT FROM $1 LIMIT 1",["product.update"]);
    expect(audit.adminUserId).toBe((await requireRow<AdminUserRow>("SELECT * FROM public.\"AdminUser\" LIMIT 1",[])).id);
    expect(JSON.parse(audit.detail)).toMatchObject({ productId: product.id, priceQar: { from: product.priceQar, to: 215 } });
    expect(updated.body).not.toHaveProperty("stock");
    expect(updated.body).not.toHaveProperty("inStock");

    const publicResponse = await request(createApp())
      .get("/api/v1/products/house-plant");
    expect(publicResponse.status).toBe(200);
    expect(publicResponse.body).not.toHaveProperty("stock");
    expect(publicResponse.body).not.toHaveProperty("inStock");
    expect(publicResponse.body).toEqual(
      expect.objectContaining({ priceQar: 215 }),
    );
  });

  it("does not attribute a no-op price update or rejected request as a product change", async () => {
    const product = await seededProduct("house-plant");
    const agent = await loggedInAgent();
    expect((await agent.patch(`/api/v1/admin/products/${product.id}`).send({ priceQar: product.priceQar })).status).toBe(200);
    expect((await agent.patch(`/api/v1/admin/products/${product.id}`).send({ priceQar: -1 })).status).toBe(400);
    expect(await fixtureCount("SELECT count(*) FROM public.\"AdminAuditLog\" WHERE \"action\" IS NOT DISTINCT FROM $1",["product.update"])).toBe(0);
  });

  it("generates unique stable identifiers for repeated names, capitalizes names and accepts a photo-free product", async () => {
    const admin = await loggedInAgent();
    const input = { name: "garden fern", category: "indoor-premium", description: "A fern for indoor spaces.", priceQar: 90, costPrice: 30 };
    const a = await admin.post("/api/v1/admin/products").send(input).expect(201);
    const b = await admin.post("/api/v1/admin/products").send(input).expect(201);
    expect(a.body.name).toBe("Garden fern");
    expect(b.body.slug).not.toBe(a.body.slug);
    const first = await attachOne(requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[a.body.id]),withMedia);
    const second = await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[b.body.id]);
    expect(first.sku).toMatch(/^QL-[A-F0-9]{32}$/);
    expect(second.sku).not.toBe(first.sku);
    expect(first.media).toHaveLength(0);
    await admin.patch(`/api/v1/admin/products/${a.body.id}`).send({ name: "new fern" }).expect(200);
    expect(await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[a.body.id])).toMatchObject({ name: "New fern", slug: first.slug, sku: first.sku });
  });

  it("deletes a product that has never been ordered", async () => {
    const product = await seededProduct("house-plant");
    const agent = await loggedInAgent();

    const response = await agent.delete(`/api/v1/admin/products/${product.id}`);

    expect(response.status).toBe(204);
    expect(await first<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[product.id])).toBeNull();
    const audit = await requireRow<AdminAuditLogRow>("SELECT * FROM public.\"AdminAuditLog\" WHERE \"action\" IS NOT DISTINCT FROM $1 LIMIT 1",["product.delete"]);
    expect(audit.adminUserId).toBe((await requireRow<AdminUserRow>("SELECT * FROM public.\"AdminUser\" LIMIT 1",[])).id);
    expect(JSON.parse(audit.detail)).toMatchObject({ productId: product.id });
  });

  it("keeps order history by refusing to delete an ordered product", async () => {
    const product = await seededProduct("house-plant");
    const order = await request(createApp())
      .post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`)
      .send(validOrder({ items: [{ productId: product.id, quantity: 1 }] }));
    expect(order.status).toBe(201);
    const agent = await loggedInAgent();

    const response = await agent.delete(`/api/v1/admin/products/${product.id}`);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("PRODUCT_HAS_ORDERS");
    expect(await first<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[product.id])).not.toBeNull();
    expect(await fixtureCount("SELECT count(*) FROM public.\"OrderItem\" WHERE \"productId\" IS NOT DISTINCT FROM $1",[product.id])).toBe(1);
    expect(await fixtureCount("SELECT count(*) FROM public.\"AdminAuditLog\" WHERE \"action\" IS NOT DISTINCT FROM $1",["product.delete"])).toBe(0);
  });

  it("rejects deleting an ordered product at the database level", async () => {
    const product = await seededProduct("house-plant");
    await request(createApp())
      .post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`)
      .send(validOrder({ items: [{ productId: product.id, quantity: 1 }] }));

    await expect(fixtureWrite("DELETE FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1",[product.id])).rejects.toMatchObject({ code: "23503" });
  });

  it("creates a published priced plant with a valid photograph", async () => {
    const agent = await loggedInAgent();
    const response = await agent.post("/api/v1/admin/products").send({
      name: "New Fern",
      nameAr: "سرخس جديد",
      slug: "new-fern",
      sku: "QL-NF-007",
      description: "A fresh fern for a shaded corner.",
      descriptionAr: "سرخس منعش لزاوية ظليلة في المنزل.",
      category: "Indoor",
      categoryAr: "نباتات داخلية",
      light: "Low indirect",
      lightAr: "إضاءة منخفضة غير مباشرة",
      priceQar: 90,
      costPrice: 35,
      imageDataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z2S8AAAAASUVORK5CYII=",
      imageAltText: "New fern in a pot",
    });

    expect(response.status).toBe(201);
    expect(response.body).toEqual(expect.objectContaining({
      slug: "new-fern",
      nameAr: "سرخس جديد",
      image: expect.objectContaining({ altText: "New fern in a pot" }),
    }));
    expect(await attachOptional(first<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",["new-fern"]),withMedia))
      .toMatchObject({ published: true, media: [{ altText: "New fern in a pot" }] });
    const audit = await requireRow<AdminAuditLogRow>("SELECT * FROM public.\"AdminAuditLog\" WHERE \"action\" IS NOT DISTINCT FROM $1 LIMIT 1",["product.create"]);
    expect(audit.adminUserId).toBe((await requireRow<AdminUserRow>("SELECT * FROM public.\"AdminUser\" LIMIT 1",[])).id);
    expect(JSON.parse(audit.detail)).toMatchObject({ productId: response.body.id, priceQar: 90, published: true });
  });

  it("uses the normalized product name as alternative text when no custom text is supplied", async () => {
    const agent = await loggedInAgent();
    const response = await agent.post("/api/v1/admin/products").send({
      name: "new fern", description: "A fresh fern for a shaded corner.", category: "Indoor",
      priceQar: 90, costPrice: 35,
      imageDataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z2S8AAAAASUVORK5CYII=",
    }).expect(201);
    expect(response.body.image.altText).toBe("New fern");
  });

  it("keeps a new product without a price (0 QAR) as an unpublished draft; published at 0 it is shown but cannot be ordered", async () => {
    const agent = await loggedInAgent();
    const response = await agent.post("/api/v1/admin/products").send({
      name: "Unpriced Fern", slug: "unpriced-fern", sku: "QL-UF-009",
      description: "A fern whose price is not confirmed yet.", category: "Indoor", light: "Low indirect",
      priceQar: 0, costPrice: 0,
      imageDataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z2S8AAAAASUVORK5CYII=",
      imageAltText: "Unpriced fern",
    });
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ slug: "unpriced-fern", priceQar: 0, published: false });

    expect((await request(createApp()).get("/api/v1/products?q=unpriced")).body.items).toEqual([]);
    const publish = await agent.patch(`/api/v1/admin/products/${response.body.id}`).send({ published: true });
    expect(publish.body).toMatchObject({ priceQar: 0, published: true });
    const publicList = await request(createApp()).get("/api/v1/products?q=unpriced");
    expect(publicList.body.items.map((item: { slug: string; priceQar: number }) => [item.slug, item.priceQar])).toEqual([["unpriced-fern", 0]]);
    const order = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`)
      .send(validOrder({ items: [{ productId: response.body.id, quantity: 1 }] }));
    expect(order.status).toBe(400);
    const priced = await agent.patch(`/api/v1/admin/products/${response.body.id}`).send({ priceQar: 45, published: true });
    expect(priced.body).toMatchObject({ priceQar: 45, published: true });
  });

  it("creates a published priced plant without a photograph", async () => {
    const agent = await loggedInAgent();
    const response = await agent.post("/api/v1/admin/products").send({
      name: "Missing Image",
      slug: "missing-image",
      sku: "QL-MI-008",
      description: "This plant has not been photographed yet.",
      category: "Indoor",
      light: "Low indirect",
      priceQar: 90,
      costPrice: 35,
    });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ slug: "missing-image", published: true, image: null, photos: [], photosMissing: 3 });
    expect(await attachOne(requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",["missing-image"]),withMedia))
      .toMatchObject({ published: true, priceQar: 90, media: [] });
    const publicProduct = await request(createApp()).get("/api/v1/products/missing-image").expect(200);
    expect(publicProduct.body).toMatchObject({ image: null, priceQar: 90 });
    const placed = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`)
      .send(validOrder({ items: [{ productId: response.body.id, quantity: 1 }] })).expect(201);
    expect(placed.body).toMatchObject({ subtotalQar: 90, deliveryChargePending: true });
  });

  it.each([
    [{ priceQar: 12.5 }, "decimal price"],
    [{ priceQar: -1 }, "negative price"],
    [{ stock: 3 }, "removed stock field"],
    [{}, "empty patch"],
  ])("rejects invalid updates: %s (%s)", async (body, _description) => {
    const product = await seededProduct("house-plant");
    const agent = await loggedInAgent();

    const response = await agent
      .patch(`/api/v1/admin/products/${product.id}`)
      .send(body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("creates and edits Arabic product content without changing English fields", async () => {
    const agent = await loggedInAgent();
    const created = await agent.post("/api/v1/admin/products").send({
      name: "Arabic Fern",
      nameAr: "سرخس عربي",
      slug: "arabic-fern",
      sku: "QL-AF-009",
      description: "A fresh fern with localized catalogue content.",
      descriptionAr: "سرخس أخضر بمحتوى عربي للعرض في المتجر.",
      category: "Indoor",
      categoryAr: "داخلي",
      light: "Low indirect",
      lightAr: "إضاءة منخفضة غير مباشرة",
      priceQar: 95,
      costPrice: 40,
      imageDataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z2S8AAAAASUVORK5CYII=",
      imageAltText: "Arabic fern in a pot",
    });

    expect(created.status).toBe(201);
    expect(created.body).toEqual(expect.objectContaining({
      nameAr: "سرخس عربي",
      categoryAr: "داخلي",
    }));

    const updated = await agent.patch(`/api/v1/admin/products/${created.body.id}`).send({
      nameAr: "سرخس عربي محدث",
      lightAr: "إضاءة متوسطة غير مباشرة",
    });
    expect(updated.status).toBe(200);
    expect(updated.body).toEqual(expect.objectContaining({
      name: "Arabic Fern",
      nameAr: "سرخس عربي محدث",
      lightAr: "إضاءة متوسطة غير مباشرة",
    }));

    const publicArabic = await request(createApp()).get("/api/v1/products/arabic-fern?lang=ar");
    expect(publicArabic.body.name).toBe("سرخس عربي محدث");
  });


});
