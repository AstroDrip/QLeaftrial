import { fixtureWrite, fixtureCount, insertBlogFixture } from "../sql-fixtures.js";
import { closePool } from "../../src/lib/pg-pool.js";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { resetDatabase, seededProduct } from "../helpers";

describe("Release 1 PostgreSQL relations", () => {
  beforeEach(async () => { await fixtureWrite("DELETE FROM public.\"BlogArticle\"",[]); await resetDatabase(); });
  afterAll(() => closePool());
  it("removes dependent blog images without affecting products", async () => {
    const product = await seededProduct("house-plant");
    const article = await insertBlogFixture({ slug: "pg-fixture", title: "Fixture", excerpt: "Fixture", author: "Fixture", topic: "Fixture", content: "[]", images: { create: { source: "blog/fixture.png", mimeType: "image/png", alt: "Fixture" } } });
    expect(article.published).toBe(false);
    await fixtureWrite("DELETE FROM public.\"BlogArticle\" WHERE \"id\" IS NOT DISTINCT FROM $1",[article.id]);
    expect(await fixtureCount("SELECT count(*) FROM public.\"BlogImage\" WHERE \"articleId\" IS NOT DISTINCT FROM $1",[article.id])).toBe(0);
    expect(await fixtureCount("SELECT count(*) FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1",[product.id])).toBe(1);
  });
});
