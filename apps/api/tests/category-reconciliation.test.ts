import { readFileSync } from "node:fs";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { prisma } from "../src/lib/prisma";
import { applyCategoryPlan, ensureCategories, inspectCategoryPlan, parsePlacementCsv, plannedPlacement } from "../src/lib/category-reconciliation";
import { buildPublicCatalogue } from "../src/lib/catalogue";
import { loggedInAgent, resetDatabase, seededProduct } from "./helpers";

const rows = parsePlacementCsv(readFileSync(new URL("../prisma/category-placement-plan.csv", import.meta.url), "utf8"));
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
    const before = await prisma.product.findMany();
    const count = await prisma.category.count();
    expect((await inspectCategoryPlan(prisma, rows)).issues.length).toBeGreaterThan(0);
    await expect(prisma.$transaction(tx => applyCategoryPlan(tx, rows))).rejects.toThrow(/differ|mismatch/);
    expect(await prisma.product.findMany()).toEqual(before);
    expect(await prisma.category.count()).toBe(count);
  });

  it("imports idempotently without changing product, media, inventory, draft or price fields", async () => {
    await prisma.product.createMany({ data: rows.map((row, index) => ({ id: row.productId, sku: row.sku, slug: row.slug, name: `Fixture ${index}`, nameAr: "نبات للاختبار", description: "Preserve fixture description", descriptionAr: "وصف محفوظ", category: "Historical category", categoryAr: "تصنيف سابق", priceQar: index < 90 ? 0 : 120, costPrice: 17, published: row.published === "True", featured: index % 2 === 0 })) });
    await prisma.productMedia.createMany({ data: Array.from({ length: 280 }, (_, index) => ({ id: `fixture-media-${index}`, productId: rows[index % 124].productId, url: `/fixture/${index}.webp`, altText: "Preserve fixture photo", sortOrder: index })) });
    await prisma.inventory.createMany({ data: rows.map(row => ({ productId: row.productId, quantity: 3 })) });
    const before = await prisma.product.findMany({ orderBy: { id: "asc" } });
    const media = await prisma.productMedia.findMany({ orderBy: { id: "asc" } });
    const result = await prisma.$transaction(tx => applyCategoryPlan(tx, rows), { timeout: 30000 });
    expect(result).toMatchObject({ products: 124, media: 280, links: 124 });
    await prisma.$transaction(tx => applyCategoryPlan(tx, rows), { timeout: 30000 });
    expect(await prisma.product.findMany({ orderBy: { id: "asc" } })).toEqual(before);
    expect(await prisma.productMedia.findMany({ orderBy: { id: "asc" } })).toEqual(media);
    expect(await prisma.product.count({ where: { published: false } })).toBe(7);
    expect(await prisma.product.count({ where: { priceQar: 0 } })).toBe(90);
    expect(await prisma.inventory.count({ where: { quantity: 3 } })).toBe(124);
    const published = await buildPublicCatalogue();
    expect(published.products).toHaveLength(117);
    expect(published.products.every(product => Boolean(product.category))).toBe(true);
    await prisma.productCategory.update({ where: { productId: rows[0].productId }, data: { sortOrder: 99 } });
    await expect(prisma.$transaction(tx => applyCategoryPlan(tx, rows))).rejects.toThrow(/refusing overwrite/);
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
    expect((await prisma.product.findUnique({ where: { id: a.id } }))).toEqual(a);
    const root = await request(createApp()).get("/api/v1/products?category=indoor").expect(200);
    const leaf = await request(createApp()).get("/api/v1/products?category=office-plants").expect(200);
    expect(root.body.items.slice(0, 2).map((item: { id: string }) => item.id)).toEqual([b.id, a.id]);
    expect(leaf.body.items.map((item: { id: string }) => item.id)).toEqual([b.id, a.id]);
    expect(leaf.body.items[0]).toMatchObject({ category: "office-plants", categoryParent: "indoor" });
    expect((await request(createApp()).get("/api/v1/products?q=office")).body.items.map((item: { id: string }) => item.id)).toEqual(expect.arrayContaining([a.id, b.id]));
    expect(await prisma.productCategory.count({ where: { productId: a.id } })).toBe(1);
  });
});
