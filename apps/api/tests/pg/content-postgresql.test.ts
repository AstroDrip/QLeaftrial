import { fixtureWrite, insertFixtures, fixtureCount, insertBlogFixture } from "../sql-fixtures.js";
import { closePool } from "../../src/lib/pg-pool.js";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { resetDatabase, seededProduct } from "../helpers";

describe("Release 1 PostgreSQL relations", () => {
  beforeEach(async () => { await fixtureWrite("DELETE FROM public.\"BlogArticle\"",[]); await resetDatabase(); });
  afterAll(() => closePool());
  it("supports shared spaces and removes dependent records without duplicating products", async () => {
    const product = await seededProduct("house-plant");
    await insertFixtures("ProductSpace",[{ productId: product.id, space: "desk" }, { productId: product.id, space: "shelf" }]);
    expect(await fixtureCount("SELECT count(*) FROM public.\"ProductSpace\" WHERE \"productId\" IS NOT DISTINCT FROM $1",[product.id])).toBe(2);
    const article = await insertBlogFixture({ slug: "pg-fixture", title: "Fixture", excerpt: "Fixture", author: "Fixture", topic: "Fixture", content: "[]", images: { create: { source: "blog/fixture.png", mimeType: "image/png", alt: "Fixture" } } });
    expect(article.published).toBe(false);
    await fixtureWrite("DELETE FROM public.\"BlogArticle\" WHERE \"id\" IS NOT DISTINCT FROM $1",[article.id]);
    expect(await fixtureCount("SELECT count(*) FROM public.\"BlogImage\" WHERE \"articleId\" IS NOT DISTINCT FROM $1",[article.id])).toBe(0);
    await fixtureWrite("DELETE FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1",[product.id]);
    expect(await fixtureCount("SELECT count(*) FROM public.\"ProductSpace\" WHERE \"productId\" IS NOT DISTINCT FROM $1",[product.id])).toBe(0);
  });
});
