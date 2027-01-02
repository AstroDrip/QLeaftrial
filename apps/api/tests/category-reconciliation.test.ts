import { rows as sqlRows, first, transaction } from "../src/lib/db-query.js";
import type { ProductRow, ProductMediaRow, ProductCategoryRow, CategoryRow } from "../src/lib/db-rows.js";
import { fixtureCount, insertFixtures, fixtureWriteRow, fixtureWrite, requireRow } from "./sql-fixtures.js";
import { getPool } from "../src/lib/pg-pool.js";
import { readFileSync } from "node:fs";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { applyCategoryPlan, ensureCategories, inspectCategoryPlan, parsePlacementCsv, plannedPlacement } from "../src/lib/category-reconciliation";
import { buildPublicCatalogue } from "../src/lib/catalogue";
import { catalogueListResponse } from "../../web/src/features/catalog/catalogue-view";
import { loggedInAgent, resetDatabase, seededProduct } from "./helpers";

const rows = parsePlacementCsv(readFileSync(new URL("../data/catalogue/category-placement-plan.csv", import.meta.url), "utf8"));
describe("owner category reconciliation", () => {
  beforeEach(resetDatabase);
  it("reads all 124 supplied placements, including direct Garden Materials and review tasks", () => {
    expect(rows).toHaveLength(124);
    expect(new Set(rows.map(row => row.productId)).size).toBe(124);
    expect(rows.filter(row => plannedPlacement(row).slug === "garden-materials")).toHaveLength(4);
    for (const row of rows) expect(plannedPlacement(row).ownerPriority).toBe(row.ownerPriority === "True");
    expect(rows.some(row => plannedPlacement(row).reviewRequired)).toBe(true);
    expect(() => plannedPlacement({ ...rows[0], topLevel: "Indoor" })).toThrow(/parent/);
    expect(() => plannedPlacement({ ...rows[0], subcategory: "Invented" })).toThrow(/Unsupported/);
  });

  it("rejects mismatched target identities without creating categories or changing products", async () => {
    await seededProduct("house-plant");
    const before = await sqlRows<ProductRow>("SELECT * FROM public.\"Product\"",[]);
    const count = await fixtureCount("SELECT count(*) FROM public.\"Category\"",[]);
    expect((await inspectCategoryPlan(getPool(), rows)).issues.length).toBeGreaterThan(0);
    await expect(transaction(tx => applyCategoryPlan(tx, rows))).rejects.toThrow(/differ|mismatch/);
    expect(await sqlRows<ProductRow>("SELECT * FROM public.\"Product\"",[])).toEqual(before);
    expect(await fixtureCount("SELECT count(*) FROM public.\"Category\"",[])).toBe(count);
  });

  it("imports idempotently without changing product, media, draft or price fields", async () => {
    await insertFixtures("Product",rows.map((row, index) => ({ id: row.productId, sku: row.sku, slug: row.slug, name: `Fixture ${index}`, nameAr: "نبات للاختبار", description: "Preserve fixture description", descriptionAr: "وصف محفوظ", category: "Historical category", categoryAr: "تصنيف سابق", priceQar: index < 90 ? 0 : 120, published: row.published === "True", featured: index % 2 === 0 })));
    await insertFixtures("ProductMedia",Array.from({ length: 280 }, (_, index) => ({ id: `fixture-media-${index}`, productId: rows[index % 124].productId, url: `/fixture/${index}.webp`, altText: "Preserve fixture photo", sortOrder: index })));
    const before = await sqlRows<ProductRow>("SELECT * FROM public.\"Product\" ORDER BY \"id\" ASC",[]);
    const media = await sqlRows<ProductMediaRow>("SELECT * FROM public.\"ProductMedia\" ORDER BY \"id\" ASC",[]);
    const result = await transaction(tx => applyCategoryPlan(tx, rows));
    expect(result).toMatchObject({ products: 124, media: 280, links: 124 });
    await transaction(tx => applyCategoryPlan(tx, rows));
    expect(await sqlRows<ProductRow>("SELECT * FROM public.\"Product\" ORDER BY \"id\" ASC",[])).toEqual(before);
    expect(await sqlRows<ProductMediaRow>("SELECT * FROM public.\"ProductMedia\" ORDER BY \"id\" ASC",[])).toEqual(media);
    expect(await fixtureCount("SELECT count(*) FROM public.\"Product\" WHERE \"published\" IS NOT DISTINCT FROM $1",[false])).toBe(7);
    expect(await fixtureCount("SELECT count(*) FROM public.\"Product\" WHERE \"priceQar\" IS NOT DISTINCT FROM $1",[0])).toBe(90);
    const published = await buildPublicCatalogue();
    expect(published.products).toHaveLength(117);
    expect(published.products.every(product => Boolean(product.category))).toBe(true);
    await fixtureWriteRow<ProductCategoryRow>("UPDATE public.\"ProductCategory\" SET \"sortOrder\"=$1 WHERE \"productId\" IS NOT DISTINCT FROM $2 RETURNING *",[99,rows[0].productId]);
    await expect(transaction(tx => applyCategoryPlan(tx, rows))).rejects.toThrow(/refusing overwrite/);
  });

  it("requires admin, aggregates parents, keeps owner order, and preserves legacy fields on reassignment", async () => {
    const a = await seededProduct("house-plant");
    const b = await seededProduct("snake-plant");
    const admin = await loggedInAgent();
    const path = `/api/v1/admin/product-category/${a.id}`;
    await request(createApp()).put(path).send({ slug: "office-plants", ownerPriority: true, sortOrder: 1 }).expect(401);
    await admin.put(path).send({ slug: "indoor", ownerPriority: true, sortOrder: 1 }).expect(400);
    await admin.put(path).send({ slug: "office-plants", ownerPriority: true, sortOrder: 2 }).expect(200);
    await admin.put(`/api/v1/admin/product-category/${b.id}`).send({ slug: "office-plants", ownerPriority: true, sortOrder: 1 }).expect(200);
    expect((await first<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[a.id]))).toEqual(a);
    const root = await request(createApp()).get("/api/v1/products?category=indoor").expect(200);
    const leaf = await request(createApp()).get("/api/v1/products?category=office-plants").expect(200);
    expect(root.body.items.slice(0, 2).map((item: { id: string }) => item.id)).toEqual([b.id, a.id]);
    expect(leaf.body.items.map((item: { id: string }) => item.id)).toEqual([b.id, a.id]);
    expect(leaf.body.items[0]).toMatchObject({ category: "office-plants", categoryParent: "indoor" });
    expect((await request(createApp()).get("/api/v1/products?q=office")).body.items.map((item: { id: string }) => item.id)).toEqual(expect.arrayContaining([a.id, b.id]));
    expect(await fixtureCount("SELECT count(*) FROM public.\"ProductCategory\" WHERE \"productId\" IS NOT DISTINCT FROM $1",[a.id])).toBe(1);
  });
  it("creates the Bougainvillea child under Indoor Plants only when an admin assigns a product", async () => {
    const product = await seededProduct("house-plant");
    const admin = await loggedInAgent();
    const beforeProducts = await sqlRows<ProductRow>('SELECT * FROM public."Product" ORDER BY "id"', []);
    const beforeMedia = await sqlRows<ProductMediaRow>('SELECT * FROM public."ProductMedia" ORDER BY "id"', []);
    const beforeOtherLinks = await sqlRows<ProductCategoryRow>('SELECT * FROM public."ProductCategory" WHERE "productId"<>$1 ORDER BY "productId"', [product.id]);

    // The test database may have created the canonical empty category during seeding.
    // Prove that the actual admin assignment path can recreate it, not just read a pre-seeded row.
    expect(await fixtureCount('SELECT count(*) FROM public."ProductCategory" pc JOIN public."Category" c ON c."id"=pc."categoryId" WHERE c."slug"=$1', ["bougainvillea"])).toBe(0);
    await fixtureWrite('DELETE FROM public."Category" WHERE "slug"=$1', ["bougainvillea"]);
    expect(await fixtureCount('SELECT count(*) FROM public."Category" WHERE "slug"=$1', ["bougainvillea"])).toBe(0);

    await admin.put(`/api/v1/admin/product-category/${product.id}`)
      .send({ slug: "bougainvillea", ownerPriority: false, sortOrder: 1 })
      .expect(200);

    const indoor = await requireRow<CategoryRow>('SELECT * FROM public."Category" WHERE "slug"=$1 LIMIT 1', ["indoor"]);
    const bougainvillea = await requireRow<CategoryRow>('SELECT * FROM public."Category" WHERE "slug"=$1 LIMIT 1', ["bougainvillea"]);
    expect(bougainvillea).toMatchObject({ parentId: indoor.id, sortOrder: 6, isActive: true });
    const assignment = await requireRow<ProductCategoryRow>('SELECT * FROM public."ProductCategory" WHERE "productId"=$1 LIMIT 1', [product.id]);
    expect(assignment).toMatchObject({ categoryId: bougainvillea.id, ownerPriority: false, sortOrder: 1 });

    // Only the product assignment explicitly saved above may change.
    expect(await sqlRows<ProductRow>('SELECT * FROM public."Product" ORDER BY "id"', [])).toEqual(beforeProducts);
    expect(await sqlRows<ProductMediaRow>('SELECT * FROM public."ProductMedia" ORDER BY "id"', [])).toEqual(beforeMedia);
    expect(await sqlRows<ProductCategoryRow>('SELECT * FROM public."ProductCategory" WHERE "productId"<>$1 ORDER BY "productId"', [product.id])).toEqual(beforeOtherLinks);

    const indoorProducts = await request(createApp()).get('/api/v1/products?category=indoor').expect(200);
    const leafProducts = await request(createApp()).get('/api/v1/products?category=bougainvillea').expect(200);
    expect(indoorProducts.body.items.some((item: { id: string }) => item.id === product.id)).toBe(true);
    expect(leafProducts.body.items.map((item: { id: string }) => item.id)).toContain(product.id);
    const filters = await request(createApp()).get('/api/v1/products/filters').expect(200);
    expect(filters.body.activeCategories).toContain('bougainvillea');
    expect(filters.body.activeCategories).toContain('seasonal');
    expect(filters.body.categoryCounts.bougainvillea).toBe(1);
    const seo = await request(createApp()).get('/api/v1/category-seo/bougainvillea').expect(200);
    expect(seo.body.state.kind).toBe('populated');
    const sitemap = await request(createApp()).get('/sitemap.xml').expect(200);
    expect(sitemap.text).toContain('/shop?category=bougainvillea');
  });
  it("creates the sixth indoor category on assignment, preserves parent filtering and matches saved pagination", async () => {
    const admin = await loggedInAgent();
    // Do not depend on seed products or their prices for the ordering assertions.
    await fixtureWrite("DELETE FROM public.\"Product\"",[]);
    const categories = await ensureCategories(getPool());
    const rows = Array.from({ length: 53 }, (_, i) => ({
      id: `merch-${String(i).padStart(2, "0")}`, slug: `merch-${i}`, sku: `MERCH-${i}`, name: `Merch ${i}`, description: "Test plant", category: "Legacy", priceQar: 100 + i, published: true,
      categorySlug: ["indoor-premium", "office-plants", "rare-exotic-plants"][i % 3], ownerPriority: i < 15 || i % 2 === 0, sortOrder: i < 30 ? Math.floor(i / 3) + 1 : 0,
    }));
    await insertFixtures("Product",rows.map(({ categorySlug, ownerPriority, sortOrder, ...row }) => row));
    await insertFixtures("ProductCategory",rows.map(row => ({ productId: row.id, categoryId: categories.get(row.categorySlug)!, ownerPriority: row.ownerPriority, sortOrder: row.sortOrder })));
    await admin.put(`/api/v1/admin/product-category/${rows[0].id}`).send({ slug: "rare-exotic-plants", ownerPriority: true, sortOrder: 1 }).expect(200);
    const root = await requireRow<CategoryRow>("SELECT * FROM public.\"Category\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",["indoor"]);
    expect(await requireRow<CategoryRow>("SELECT * FROM public.\"Category\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",["rare-exotic-plants"])).toMatchObject({ parentId: root.id, sortOrder: 5 });
    // A non-default category order must be honoured both live and from the snapshot.
    const office = await requireRow<CategoryRow>("SELECT * FROM public.\"Category\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",["office-plants"]);
    try {
      await fixtureWriteRow<CategoryRow>("UPDATE public.\"Category\" SET \"sortOrder\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[0,new Date(),office.id]);
      const snapshot = await buildPublicCatalogue();
      const all: string[] = [];
      for (const page of [1, 2, 3]) {
        const live = await request(createApp()).get(`/api/v1/products?sort=owner&page=${page}`).expect(200);
        const saved = catalogueListResponse(snapshot.products, { sort: "owner", page }, snapshot.categoryOrder);
        const ids = live.body.items.map((item: { id: string }) => item.id);
        expect(ids).toEqual(saved.items.map(item => item.id));
        expect(live.body.totalItems).toBe(rows.length);
        all.push(...ids);
      }
      expect(all[0]).toBe(rows[1].id);
      expect(new Set(all).size).toBe(rows.length);
      expect(all.slice(30).every(id => rows.find(row => row.id === id)?.sortOrder === 0)).toBe(true);
      for (const category of ["indoor", "indoor-premium", "rare-exotic-plants"]) {
        const live = await request(createApp()).get(`/api/v1/products?category=${category}`).expect(200);
        const saved = catalogueListResponse(snapshot.products, { category }, snapshot.categoryOrder);
        expect(live.body.items.map((item: { id: string }) => item.id)).toEqual(saved.items.map(item => item.id));
        if (category === "rare-exotic-plants") expect(live.body.items.some((item: { id: string }) => item.id === rows[0].id)).toBe(true);
        if (category === "indoor-premium") expect(live.body.items.some((item: { id: string }) => item.id === rows[0].id)).toBe(false);
      }
      const home = await request(createApp()).get("/api/v1/products?sort=owner&scope=home").expect(200);
      expect(home.body.items.map((item: { id: string }) => item.id)).toEqual(catalogueListResponse(snapshot.products, { sort: "owner", scope: "home" }, snapshot.categoryOrder).items.map(item => item.id));
      const priced = await request(createApp()).get("/api/v1/products?sort=price-desc").expect(200);
      expect(priced.body.items[0].id).toBe(rows[52].id);
      const filters = await request(createApp()).get("/api/v1/products/filters").expect(200);
      expect(filters.body.categoryCounts.indoor).toBe(rows.length);
      expect(filters.body.categoryCounts["rare-exotic-plants"]).toBe(rows.filter(row => row.categorySlug === "rare-exotic-plants").length + 1);
      const sitemap = await request(createApp()).get("/sitemap.xml").expect(200);
      expect(sitemap.text).toContain("/shop?category=rare-exotic-plants");
    } finally {
      await fixtureWriteRow<CategoryRow>("UPDATE public.\"Category\" SET \"sortOrder\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[office.sortOrder,new Date(),office.id]);
    }
  });
});
