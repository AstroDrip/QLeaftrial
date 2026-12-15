import { rows } from "../src/lib/db-query.js";
import type { ProductRow, ProductCategoryRow } from "../src/lib/db-rows.js";
import { fixtureWrite, requireRow, fixtureWriteRow, attachOne, withCategory } from "./sql-fixtures.js";
import { closePool } from "../src/lib/pg-pool.js";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { seedDatabase } from "../scripts/seed";
import { createApp } from "../src/app";

describe("product search through the API", () => {
  beforeEach(async () => {
    await fixtureWrite("DELETE FROM public.\"OrderItem\"",[]);
    await fixtureWrite("DELETE FROM public.\"Order\"",[]);
    await fixtureWrite("DELETE FROM public.\"Product\"",[]);
    await fixtureWrite("DELETE FROM public.\"AdminUser\"",[]);
    await seedDatabase();
  });

  afterAll(() => closePool());

  it("finds the real product records in any letter case, and never returns internal fields", async () => {
    const product = await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"published\" IS NOT DISTINCT FROM $1 ORDER BY \"slug\" ASC LIMIT 1",[true]);
    const word = product.name.split(" ")[0];
    for (const query of [word.toLowerCase(), word.toUpperCase()]) {
      const response = await request(createApp()).get(`/api/v1/products?q=${encodeURIComponent(query)}`);
      expect(response.status).toBe(200);
      expect(response.body.items.map((item: { slug: string }) => item.slug)).toContain(product.slug);
      for (const item of response.body.items) {
        for (const field of ["costPrice", "searchAliases", "needsReview", "reviewNote", "sku"]) expect(item).not.toHaveProperty(field);
      }
    }
  });

  it("searches aliases maintained in admin, and picks up an alias change straight away", async () => {
    const product = await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"published\" IS NOT DISTINCT FROM $1 ORDER BY \"slug\" ASC LIMIT 1",[true]);
    const before = await request(createApp()).get("/api/v1/products?q=zanzibar");
    expect(before.body.totalItems).toBe(0);

    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"searchAliases\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",["zanzibar gem, زاميا",new Date(),product.id]);
    const english = await request(createApp()).get("/api/v1/products?q=zanzibar");
    expect(english.body.items[0].slug).toBe(product.slug);
    const arabic = await request(createApp()).get(`/api/v1/products?q=${encodeURIComponent("زاميا")}`);
    expect(arabic.body.items[0].slug).toBe(product.slug);
  });

  it("does not search unpublished products", async () => {
    const product = await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"published\" IS NOT DISTINCT FROM $1 ORDER BY \"slug\" ASC LIMIT 1",[true]);
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"published\"=$1,\"searchAliases\"=$2,\"updatedAt\"=$3 WHERE \"id\" IS NOT DISTINCT FROM $4 RETURNING *",[false,"hiddenword",new Date(),product.id]);
    const response = await request(createApp()).get("/api/v1/products?q=hiddenword");
    expect(response.body.totalItems).toBe(0);
  });

  it("ranks by relevance by default, keeps a chosen sort, and still applies the other filters", async () => {
    const products = await rows<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"published\" IS NOT DISTINCT FROM $1 ORDER BY \"slug\" ASC",[true]);
    const [target] = products;
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"searchAliases\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",["qleavesprobe",new Date(),target.id]);
    const others = products.slice(1, 3);
    for (const other of others) await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"description\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[`${other.description} Mentions qleavesprobe once.`,new Date(),other.id]);

    const ranked = await request(createApp()).get("/api/v1/products?q=qleavesprobe");
    expect(ranked.body.items[0].slug).toBe(target.slug);
    expect(ranked.body.totalItems).toBe(1 + others.length);

    const byPrice = await request(createApp()).get("/api/v1/products?q=qleavesprobe&sort=price-desc");
    const prices = byPrice.body.items.map((item: { priceQar: number }) => item.priceQar);
    expect(prices).toEqual([...prices].sort((a, b) => b - a));

    const link = await attachOne(requireRow<ProductCategoryRow>("SELECT * FROM public.\"ProductCategory\" WHERE \"productId\" IS NOT DISTINCT FROM $1 LIMIT 1",[target.id]),withCategory);
    const category = await request(createApp()).get(`/api/v1/products?q=qleavesprobe&category=${encodeURIComponent(link.category.slug)}`);
    for (const item of category.body.items) expect(item.category).toBe(link.category.slug);
    expect(category.body.items.map((item: { slug: string }) => item.slug)).toContain(target.slug);
  });

  it("answers an empty search with the normal list and a nonsense search with nothing", async () => {
    const all = await request(createApp()).get("/api/v1/products?q=");
    expect(all.status).toBe(200);
    expect(all.body.totalItems).toBeGreaterThan(0);
    const none = await request(createApp()).get("/api/v1/products?q=xqzvw");
    expect(none.body).toEqual(expect.objectContaining({ items: [], totalItems: 0 }));
  });
});
