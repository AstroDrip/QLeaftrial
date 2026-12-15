import type { ProductRow, CategoryRow } from "../src/lib/db-rows.js";
import { fixtureWrite, fixtureWriteRow, requireRow, insertProductFixture, insertFixtures } from "./sql-fixtures.js";
import { closePool } from "../src/lib/pg-pool.js";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { seedDatabase } from "../scripts/seed";
import { createApp } from "../src/app";

describe("product catalogue", () => {
  beforeEach(async () => {
    await fixtureWrite("DELETE FROM public.\"OrderItem\"",[]);
    await fixtureWrite("DELETE FROM public.\"Order\"",[]);
    await fixtureWrite("DELETE FROM public.\"Product\"",[]);
    await fixtureWrite("DELETE FROM public.\"AdminUser\"",[]);
    await seedDatabase();
  });

  afterAll(() => closePool());

  it("filters published products and excludes admin-only fields", async () => {
    const response = await request(createApp()).get("/api/v1/products?q=house");

    expect(response.status).toBe(200);
    expect(response.body.items[0]).toEqual(expect.objectContaining({
      slug: "house-plant", priceQar: 180,
    }));
    expect(response.body.items[0]).not.toHaveProperty("costPrice");
    expect(response.body.items[0]).not.toHaveProperty("stock");
    expect(response.body.items[0]).not.toHaveProperty("inStock");
    expect(response.body).toEqual(expect.objectContaining({
      page: 1,
      pageSize: 24,
      totalItems: 1,
      totalPages: 1,
    }));
  });

  it("returns a product detail without AR metadata", async () => {
    const response = await request(createApp()).get("/api/v1/products/house-plant");

    expect(response.status).toBe(200);
    expect(response.body).toEqual(
      expect.objectContaining({
        slug: "house-plant",
        priceQar: 180,
      }),
    );
    expect(response.body).not.toHaveProperty("arAsset");
    expect(response.body).not.toHaveProperty("stock");
    expect(response.body).not.toHaveProperty("inStock");
  });
  it("carries existing bilingual card descriptions through product listings", async () => {
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"description\"=$1,\"descriptionAr\"=$2,\"placement\"=$3,\"updatedAt\"=$4 WHERE \"slug\" IS NOT DISTINCT FROM $5 RETURNING *",["Owner description.","وصف النبات من المالك","indoor",new Date(),"house-plant"]);
    const en = await request(createApp()).get("/api/v1/products?q=house").expect(200);
    const ar = await request(createApp()).get("/api/v1/products?q=house&lang=ar").expect(200);
    expect(en.body.items[0]).toMatchObject({ description: "Owner description.", placement: "indoor" });
    expect(ar.body.items[0]).toMatchObject({ description: "وصف النبات من المالك", descriptionAr: "وصف النبات من المالك" });
  });

  it("filters by category and light while excluding unpublished products", async () => {
    const category = await requireRow<CategoryRow>("SELECT * FROM public.\"Category\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",["indoor-premium"]);
    await insertProductFixture({
        slug: "unpublished-house-plant",
        sku: "QL-UHP-001",
        name: "Unpublished House Plant",
        description: "This product must remain private.",
        category: "Indoor",
        light: "Bright indirect",
        priceQar: 1,
        costPrice: 1,
        published: false,
        categories: { create: { categoryId: category.id, sortOrder: 10000 } },
      });

    const response = await request(createApp())
      .get("/api/v1/products?category=indoor&light=Bright%20indirect&page=1");

    expect(response.status).toBe(200);
    expect(response.body.items).toHaveLength(2);
    expect(response.body.items.map((product: { slug: string }) => product.slug))
      .toEqual(expect.arrayContaining(["house-plant", "fiddle-leaf-fig"]));
    expect(response.body.items.map((product: { slug: string }) => product.slug))
      .not.toContain("unpublished-house-plant");
  });

  it("compresses JSON responses and requires product catalogue revalidation", async () => {
    const listResponse = await request(createApp())
      .get("/api/v1/products?page=1")
      .set("Accept-Encoding", "gzip");

    expect(listResponse.status).toBe(200);
    expect(listResponse.headers["content-encoding"]).toBe("gzip");
    expect(listResponse.headers["cache-control"]).toBe("public, max-age=0, s-maxage=60, stale-while-revalidate=120");

    const detailResponse = await request(createApp())
      .get("/api/v1/products/house-plant")
      .set("Accept-Encoding", "gzip");

    expect(detailResponse.status).toBe(200);
    expect(detailResponse.headers["cache-control"]).toBe("public, max-age=0, s-maxage=60, stale-while-revalidate=120");
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"published\"=$1,\"updatedAt\"=$2 WHERE \"slug\" IS NOT DISTINCT FROM $3 RETURNING *",[false,new Date(),"house-plant"]);
    const unpublished = await request(createApp()).get("/api/v1/products/house-plant").expect(404);
    expect(unpublished.headers["cache-control"]).toBe("no-store");
  });

  it("returns Arabic product copy alongside the canonical product fields", async () => {
    const response = await request(createApp()).get("/api/v1/products/house-plant");

    expect(response.status).toBe(200);
    expect(response.body).toEqual(expect.objectContaining({
      nameAr: "نبات منزلي",
      descriptionAr: expect.any(String),
      categoryAr: "نباتات داخلية مميزة",
      lightAr: "إضاءة ساطعة غير مباشرة",
    }));
  });

  it("searches Arabic product copy", async () => {
    const response = await request(createApp()).get("/api/v1/products?q=" + encodeURIComponent("منزلي"));

    expect(response.status).toBe(200);
    expect(response.body.items.map((product: { slug: string }) => product.slug)).toContain("house-plant");
  });

  it("returns the public error shape when a product is absent", async () => {
    const response = await request(createApp()).get("/api/v1/products/missing-plant");

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: expect.objectContaining({ code: "PRODUCT_NOT_FOUND", message: expect.any(String) }),
    });
  });

  it("sorts the complete result set before applying pagination", async () => {
    const response = await request(createApp()).get(
      "/api/v1/products?sort=price-desc&page=1",
    );

    expect(response.status).toBe(200);
    expect(response.body.items[0]).toEqual(expect.objectContaining({
      slug: "fiddle-leaf-fig",
      priceQar: 260,
    }));
  });

  it("uses a stable slug tie-breaker for equal prices", async () => {
    await insertFixtures("Product",[
        {
          slug: "z-equal-price",
          sku: "QL-ZEP-001",
          name: "Z Equal Price",
          description: "Price sorting fixture.",
          category: "Indoor",
          light: "Indirect",
          priceQar: 90,
          costPrice: 40,
          published: true,
        },
        {
          slug: "a-equal-price",
          sku: "QL-AEP-001",
          name: "A Equal Price",
          description: "Price sorting fixture.",
          category: "Indoor",
          light: "Indirect",
          priceQar: 90,
          costPrice: 40,
          published: true,
        },
      ]);

    const response = await request(createApp()).get(
      "/api/v1/products?sort=price-asc&page=1",
    );
    const tiedSlugs = response.body.items
      .filter((product: { priceQar: number }) => product.priceQar === 90)
      .map((product: { slug: string }) => product.slug);

    expect(tiedSlugs).toEqual(["a-equal-price", "z-equal-price"]);
  });

  it("returns filter metadata independently of catalogue pagination", async () => {
    await insertProductFixture({
        slug: "patio-palm",
        sku: "QL-PP-100",
        name: "Patio Palm",
        description: "A published outdoor plant.",
        category: "Outdoor",
        light: "Full sun",
        priceQar: 300,
        costPrice: 150,
        published: true,
      });

    const response = await request(createApp()).get("/api/v1/products/filters");

    expect(response.status).toBe(200);
    expect(response.body.categories).toContain("Outdoor Plants");
    expect(response.body.lights).toContain("Direct sun");
    expect(response.body.categoryLabels.indoor).toBe("نباتات داخلية");
    expect(response.body.lightLabels["Bright indirect"]).toBe("إضاءة ساطعة غير مباشرة");
  });

  it("localizes Arabic product responses, search, and filters with English fallback", async () => {
    const list = await request(createApp()).get("/api/v1/products?lang=ar&q=%D9%85%D9%86%D8%B2%D9%84%D9%8A");
    expect(list.status).toBe(200);
    expect(list.body.items).toContainEqual(
      expect.objectContaining({
        slug: "house-plant",
        name: "نبات منزلي",
        category: "indoor-premium",
        light: "إضاءة ساطعة غير مباشرة",
      }),
    );

    const detail = await request(createApp()).get("/api/v1/products/house-plant?lang=ar");
    expect(detail.status).toBe(200);
    expect(detail.body).toEqual(expect.objectContaining({
      name: "نبات منزلي",
      description: expect.stringContaining("أوراق"),
    }));

    const filters = await request(createApp()).get("/api/v1/products/filters?lang=ar");
    expect(filters.status).toBe(200);
    expect(filters.body.categories).toContain("نباتات داخلية");
    expect(filters.body.lights).toContain("Bright indirect");
    expect(filters.body.lightLabels["Bright indirect"]).toBe("إضاءة ساطعة غير مباشرة");
  });


  it("finds enriched light descriptions using the same stable filter key in both languages", async () => {
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"light\"=$1,\"updatedAt\"=$2 WHERE \"slug\" IS NOT DISTINCT FROM $3 RETURNING *",["Bright indirect light with gentle morning sun; acclimatise gradually to stronger direct sun.",new Date(),"house-plant"]);
    for (const lang of ["en", "ar"]) {
      const response = await request(createApp()).get(`/api/v1/products?lang=${lang}&light=Bright%20indirect`);
      expect(response.status).toBe(200);
      expect(response.body.items).toEqual(expect.arrayContaining([expect.objectContaining({ slug: "house-plant" })]));
    }
  });

});
