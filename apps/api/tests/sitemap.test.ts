import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { prisma } from "../src/lib/prisma";
import { resetDatabase } from "./helpers";

async function product(slug: string, published: boolean, updatedAt: Date) {
  return prisma.product.create({
    data: {
      slug,
      sku: `SKU-${slug}`,
      name: slug,
      description: "A sitemap test product.",
      category: "Indoor",
      light: "Indirect",
      priceQar: 100,
      costPrice: 40,
      published,
      updatedAt,
    },
  });
}

describe("dynamic sitemap", () => {
  beforeEach(async () => { await prisma.blogArticle.deleteMany(); await resetDatabase(); });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => { await prisma.blogArticle.deleteMany(); await prisma.$disconnect(); });

  it("includes published products, excludes drafts, and escapes XML", async () => {
    const zebra = await product("zebra-plant", true, new Date("2026-09-04T10:00:00.000Z"));
    const category = await prisma.category.upsert({ where: { slug: "trees" }, update: {}, create: { slug: "trees", name: "Trees", sortOrder: 3 } });
    await prisma.productCategory.create({ data: { productId: zebra.id, categoryId: category.id, sortOrder: 1 } });
    const article = { title: "Plant care", excerpt: "Care notes", author: "QLeaves", topic: "Care", content: JSON.stringify([{ type: "paragraph", text: "Care notes" }]), language: "en", updatedAt: new Date("2026-09-04T10:00:00.000Z") };
    await prisma.blogArticle.create({ data: { ...article, slug: "plant-care", published: true, publishedAt: new Date("2026-09-04T10:00:00.000Z") } });
    await prisma.blogArticle.create({ data: { ...article, slug: "draft-care", published: false } });
    await product("fern&fig", true, new Date("2026-09-03T10:00:00.000Z"));
    await product("draft-plant", false, new Date("2026-09-02T10:00:00.000Z"));

    const response = await request(createApp()).get("/sitemap.xml");

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toMatch(/^application\/xml/);
    expect(response.headers["cache-control"]).toBe("public, s-maxage=300, stale-while-revalidate=3600");
    expect(response.text).toContain("https://qleaves.qa/plants/fern&amp;fig");
    expect(response.text).toContain("https://qleaves.qa/plants/zebra-plant");
    expect(response.text).not.toContain("draft-plant");
    for (const path of ["/about", "/services", "/blog", "/blog/plant-care", "/shop?category=trees"]) expect(response.text).toContain(`<loc>https://qleaves.qa${path}</loc>`);
    expect(response.text).not.toContain("draft-care");
    expect(response.text).not.toContain("/shop?category=gift-plants");
    expect(response.text).not.toContain("/checkout");
    expect(response.text).not.toContain("<priority>");
    expect(response.text.indexOf("fern&amp;fig")).toBeLessThan(response.text.indexOf("zebra-plant"));
    expect(response.text).toContain("2026-09-03T10:00:00.000Z");
  });

  it("returns a controlled XML 503 when the catalogue query fails", async () => {
    vi.spyOn(prisma.product, "findMany").mockRejectedValueOnce(new Error("database secret details"));
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await request(createApp()).get("/sitemap.xml");

    expect(response.status).toBe(503);
    expect(response.headers["content-type"]).toMatch(/^application\/xml/);
    expect(response.text).toContain("Sitemap temporarily unavailable");
    expect(response.text).not.toContain("database secret details");
    expect(errorLog.mock.calls.flat().join(" ")).not.toContain("database secret details");
  });
});
