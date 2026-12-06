import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/lib/prisma";
import { resetDatabase, seededProduct } from "../helpers";

describe("Release 1 PostgreSQL relations", () => {
  beforeEach(async () => { await prisma.blogArticle.deleteMany(); await resetDatabase(); });
  afterAll(() => prisma.$disconnect());
  it("supports shared spaces and removes dependent records without duplicating products", async () => {
    const product = await seededProduct("house-plant");
    await prisma.productSpace.createMany({ data: [{ productId: product.id, space: "desk" }, { productId: product.id, space: "shelf" }] });
    expect(await prisma.productSpace.count({ where: { productId: product.id } })).toBe(2);
    const article = await prisma.blogArticle.create({ data: { slug: "pg-fixture", title: "Fixture", excerpt: "Fixture", author: "Fixture", topic: "Fixture", content: "[]", images: { create: { source: "blog/fixture.png", mimeType: "image/png", alt: "Fixture" } } } });
    expect(article.published).toBe(false);
    await prisma.blogArticle.delete({ where: { id: article.id } });
    expect(await prisma.blogImage.count({ where: { articleId: article.id } })).toBe(0);
    await prisma.product.delete({ where: { id: product.id } });
    expect(await prisma.productSpace.count({ where: { productId: product.id } })).toBe(0);
  });
});
