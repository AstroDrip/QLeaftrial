import { failSqlOnce } from "./sql-faults.js";
import type { ProductRow } from "../src/lib/db-rows.js";
import { insertProductFixture, fixtureWrite, fixtureWriteRow, fixtureTreesCategory, insertFixture, insertBlogFixture } from "./sql-fixtures.js";
import { closePool } from "../src/lib/pg-pool.js";
import request from "supertest";
import { readFile } from "node:fs/promises";
import { createPageMetadataRouter } from "../src/modules/seo/page-metadata";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { resetDatabase } from "./helpers";

async function product(slug: string, published: boolean, updatedAt: Date) {
  return insertProductFixture({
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
    });
}

describe("dynamic sitemap", () => {
  beforeEach(async () => { await fixtureWrite("DELETE FROM public.\"BlogArticle\"",[]); await resetDatabase(); });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => { await fixtureWrite("DELETE FROM public.\"BlogArticle\"",[]); await closePool(); });

  it("includes published products, excludes drafts, and escapes XML", async () => {
    const zebra = await product("zebra-plant", true, new Date("2026-09-04T10:00:00.000Z"));
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"nameAr\"=$1,\"descriptionAr\"=$2,\"updatedAt\"=$3 WHERE \"id\" IS NOT DISTINCT FROM $4 RETURNING *",["نبات زيبر","نبات داخلي جميل",new Date(),zebra.id]);
    const category = await fixtureTreesCategory();
    await insertFixture("ProductCategory",{ productId: zebra.id, categoryId: category.id, sortOrder: 1 });
    const article = { title: "Plant care", excerpt: "Care notes", author: "QLeaves", topic: "Care", content: JSON.stringify([{ type: "paragraph", text: "Care notes" }]), language: "en", updatedAt: new Date("2026-09-04T10:00:00.000Z") };
    await insertBlogFixture({ ...article, slug: "plant-care", published: true, publishedAt: new Date("2026-09-04T10:00:00.000Z") });
    await insertBlogFixture({ ...article, slug: "draft-care", published: false });
    await product("fern&fig", true, new Date("2026-09-03T10:00:00.000Z"));
    await product("draft-plant", false, new Date("2026-09-02T10:00:00.000Z"));

    const response = await request(createApp()).get("/sitemap.xml");

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toMatch(/^application\/xml/);
    expect(response.headers["cache-control"]).toBe("public, s-maxage=300, stale-while-revalidate=3600");
    expect(response.text).toContain("https://qleaves.qa/plants/fern&amp;fig");
    expect(response.text).toContain("https://qleaves.qa/plants/zebra-plant");
    expect(response.text).not.toContain("draft-plant");
    for (const path of ["/about", "/services", "/blog", "/blog/plant-care", "/shop?category=outdoor", "/shop?category=trees"]) expect(response.text).toContain(`<loc>https://qleaves.qa${path}</loc>`);
    expect(response.text).toContain("xmlns:xhtml=\"http://www.w3.org/1999/xhtml\"");
    expect(response.text).toContain("<loc>https://qleaves.qa/plants/zebra-plant?lang=ar</loc>");
    expect(response.text).toContain('hreflang="ar-QA" href="https://qleaves.qa/shop?category=trees&amp;lang=ar"');
    expect(response.text).not.toContain("fern&amp;fig?lang=ar");
    expect(response.text).not.toContain("/blog/plant-care?lang=ar");
    expect(response.text).not.toContain("draft-care");
    expect(response.text).not.toContain("/shop?category=gift-plants");
    expect(response.text).not.toContain("/shop?category=indoor");
    expect(response.text).not.toContain("/shop?category=rare-exotic-plants");
    expect(response.text.match(/<loc>https:\/\/qleaves\.qa\/shop\?category=outdoor<\/loc>/g)).toHaveLength(1);
    expect(response.text).not.toContain("/checkout");
    expect(response.text).not.toContain("<priority>");
    expect(response.text.indexOf("fern&amp;fig")).toBeLessThan(response.text.indexOf("zebra-plant"));
    expect(response.text).toContain("2026-09-03T10:00:00.000Z");
  });

  it("serves route metadata before JavaScript, escaping product text and distinguishing missing from temporary failures", async () => {
    const live = await product("safe-plant", true, new Date());
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"name\"=$1,\"nameAr\"=$2,\"descriptionAr\"=$3,\"updatedAt\"=$4 WHERE \"id\" IS NOT DISTINCT FROM $5 RETURNING *",['Fern <script>alert(1)</script>',"سرخس","نبات سرخس جميل",new Date(),live.id]);
    await product("secret-draft", false, new Date());
    const loadShell = () => readFile(new URL("../../web/index.html", import.meta.url), "utf8");
    const app = createApp({ beforeRoutes: server => server.use(createPageMetadataRouter(loadShell)) });
    const english = await request(app).get("/plants/safe-plant");
    expect(english.status).toBe(200);
    expect(english.text).toContain("Fern &lt;script&gt;alert(1)&lt;/script&gt; in Qatar | QLeaves");
    expect(english.text).not.toContain("<script>alert(1)</script>");
    expect(english.text).toContain('rel="canonical" href="https://qleaves.qa/plants/safe-plant"');
    expect(english.text).toContain('hreflang="ar-QA" href="https://qleaves.qa/plants/safe-plant?lang=ar"');
    expect(english.text).toContain('id="root"');
    const arabic = await request(app).get("/plants/safe-plant?lang=ar");
    expect(arabic.status).toBe(200);
    expect(arabic.text).toContain('<html lang="ar" dir="rtl">');
    expect(arabic.text).toContain('rel="canonical" href="https://qleaves.qa/plants/safe-plant?lang=ar"');
    const category = await request(app).get("/shop?category=indoor&page=2&lang=ar");
    expect(category.text).toContain('rel="canonical" href="https://qleaves.qa/shop?category=indoor&amp;page=2&amp;lang=ar"');
    expect((await request(app).get("/shop?category=indoor&q=fern")).text).toContain('content="noindex, follow"');
    const missing = await request(app).get("/plants/secret-draft");
    expect(missing.status).toBe(404);
    expect(missing.text).toContain('content="noindex, follow"');
    expect(missing.text).not.toContain("secret-draft in Qatar");
    expect((await request(app).get("/blog/missing")).status).toBe(404);
    failSqlOnce(sql=>sql.includes('FROM public."Product"'),new Error("database secret details"));
    const unavailable = await request(app).get("/plants/safe-plant");
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers["retry-after"]).toBe("5");
    expect(unavailable.text).not.toContain("noindex");
    expect(unavailable.text).not.toContain("database secret details");
  });

  it("returns a controlled XML 503 when the catalogue query fails", async () => {
    failSqlOnce(sql=>sql.includes('FROM public."Product"'),new Error("database secret details"));
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await request(createApp()).get("/sitemap.xml");

    expect(response.status).toBe(503);
    expect(response.headers["content-type"]).toMatch(/^application\/xml/);
    expect(response.text).toContain("Sitemap temporarily unavailable");
    expect(response.text).not.toContain("database secret details");
    expect(errorLog.mock.calls.flat().join(" ")).not.toContain("database secret details");
  });
});
