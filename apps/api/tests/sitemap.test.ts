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
    await insertBlogFixture({ ...article, slug: "test-test", published: true, publishedAt: new Date("2026-09-04T10:00:00.000Z") });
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
    for (const path of ["/about", "/services", "/green-spaces", "/green-spaces/plant-care", "/shop?category=outdoor", "/shop?category=trees"]) expect(response.text).toContain(`<loc>https://qleaves.qa${path}</loc>`);
    expect(response.text).toContain("xmlns:xhtml=\"http://www.w3.org/1999/xhtml\"");
    expect(response.text).toContain("<loc>https://qleaves.qa/plants/zebra-plant?lang=ar</loc>");
    expect(response.text).toContain('hreflang="ar-QA" href="https://qleaves.qa/shop?category=trees&amp;lang=ar"');
    expect(response.text).not.toContain("fern&amp;fig?lang=ar");
    expect(response.text).not.toContain("/green-spaces/plant-care?lang=ar");
    expect(response.text).not.toContain("draft-care");
    expect(response.text).not.toContain("test-test");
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
    const trees = await fixtureTreesCategory();
    await insertFixture("ProductCategory", { productId: live.id, categoryId: trees.id, sortOrder: 1 });
    await insertFixture("Review", { customerName: "Plant owner", body: "Healthy plant", rating: 5, productId: live.id, published: true, reviewedAt: new Date("2026-09-04T10:00:00.000Z") });
    await insertFixture("Review", { customerName: "Unpublished", body: "Hidden review", rating: 1, productId: live.id, published: false });
    await product("secret-draft", false, new Date());
    await insertBlogFixture({ slug: "test-test", title: "Test !", excerpt: "Temporary test post", author: "QLeaves", topic: "Test", content: JSON.stringify([{ type: "paragraph", text: "Temporary" }]), language: "en", published: true, publishedAt: new Date() });
    const loadShell = () => readFile(new URL("../../web/index.html", import.meta.url), "utf8");
    const app = createApp({ beforeRoutes: server => server.use(createPageMetadataRouter(loadShell)) });
    const english = await request(app).get("/plants/safe-plant");
    expect(english.status).toBe(200);
    expect(english.text).toContain("Fern &lt;script&gt;alert(1)&lt;/script&gt; in Qatar | QLeaves");
    expect(english.text).not.toContain("<script>alert(1)</script>");
    expect(english.text).toContain('rel="canonical" href="https://qleaves.qa/plants/safe-plant"');
    expect(english.text).toContain('hreflang="ar-QA" href="https://qleaves.qa/plants/safe-plant?lang=ar"');
    expect(english.text).toContain('id="root"');
    const reviewedGraph = JSON.parse(english.text.match(/<script type="application\/ld\+json" data-qleaves-seo="true">([\s\S]*?)<\/script>/)?.[1] ?? "[]") as Array<Record<string, unknown>>;
    const reviewedProduct = reviewedGraph.find(item => item["@type"] === "Product");
    expect(reviewedProduct).toMatchObject({ aggregateRating: { ratingValue: 5, reviewCount: 1 }, review: [{ reviewBody: "Healthy plant" }] });
    expect(JSON.stringify(reviewedGraph)).not.toContain("Hidden review");
    const arabic = await request(app).get("/plants/safe-plant?lang=ar");
    expect(arabic.status).toBe(200);
    expect(arabic.text).toContain('<html lang="ar" dir="rtl">');
    expect(arabic.text).toContain('rel="canonical" href="https://qleaves.qa/plants/safe-plant?lang=ar"');
    const category = await request(app).get("/shop?category=trees&page=2&lang=ar");
    expect(category.text).toContain('rel="canonical" href="https://qleaves.qa/shop?category=trees&amp;page=2&amp;lang=ar"');
    expect((await request(app).get("/shop?category=trees&q=fern")).text).toContain('content="noindex, follow"');
    if (trees.parentId) await fixtureWrite('UPDATE public."Category" SET "isActive"=false WHERE "id"=$1', [trees.parentId]);
    expect((await request(app).get("/shop?category=trees")).text).toContain('content="noindex, follow"');
    const activeFilters = await request(app).get("/api/v1/products/filters");
    expect(activeFilters.body.activeCategories).not.toContain("trees");
    const zero = await product("zero-price-schema", true, new Date());
    await fixtureWriteRow<ProductRow>('UPDATE public."Product" SET "priceQar"=0 WHERE "id"=$1 RETURNING *', [zero.id]);
    const zeroPage = await request(app).get("/plants/zero-price-schema");
    const initialGraph = JSON.parse(zeroPage.text.match(/<script type="application\/ld\+json" data-qleaves-seo="true">([\s\S]*?)<\/script>/)?.[1] ?? "[]") as Array<Record<string, unknown>>;
    expect(initialGraph.map(item => item["@type"])).toEqual(expect.arrayContaining(["Organization", "WebSite", "Product", "BreadcrumbList"]));
    const structuredProduct = initialGraph.find(item => item["@type"] === "Product");
    expect(structuredProduct).not.toHaveProperty("offers");
    const home = await request(app).get("/?lang=ar");
    expect(home.text).toContain("نباتات داخلية وخارجية في قطر | QLeaves");
    expect(home.text).toContain('rel="canonical" href="https://qleaves.qa/?lang=ar"');
    const about = await request(app).get("/about?lang=ar");
    expect(about.text).toContain("من نحن | QLeaves");
    expect(about.text).toContain('rel="canonical" href="https://qleaves.qa/about?lang=ar"');
    expect(about.text).toContain('<html lang="ar" dir="rtl">');
    const privacy = await request(app).get("/privacy");
    expect(privacy.text).toContain("Privacy Policy | QLeaves");
    const terms = await request(app).get("/terms?lang=ar");
    expect(terms.text).toContain("الشروط والأحكام | QLeaves");
    const services = await request(app).get("/services");
    expect(services.text).toContain("Office plant maintenance in Qatar | QLeaves");
    expect(services.text).toContain('"@type":"Service"');
    const testArticle = await request(app).get("/green-spaces/test-test");
    expect(testArticle.text).toContain('content="noindex, follow"');
    expect(testArticle.text).not.toContain('"@type":"BlogPosting"');
    const blogList = await request(app).get("/api/v1/blog?language=en");
    expect(blogList.body.items.map((item: { slug: string }) => item.slug)).not.toContain("test-test");
    const missing = await request(app).get("/plants/secret-draft");
    expect(missing.status).toBe(404);
    expect(missing.text).toContain('content="noindex, follow"');
    expect(missing.text).not.toContain("secret-draft in Qatar");
    expect((await request(app).get("/green-spaces/missing")).status).toBe(404);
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
