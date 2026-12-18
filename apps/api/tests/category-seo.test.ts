import { readFile } from "node:fs/promises";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { createPageMetadataRouter } from "../src/modules/seo/page-metadata";
import { resetDatabase } from "./helpers";
import { fixtureTreesCategory, fixtureWrite, insertFixture, insertProductFixture } from "./sql-fixtures";
import { failSqlOnce, restoreSqlFaults } from "./sql-faults";

const shell = () => readFile(new URL("../../web/index.html", import.meta.url), "utf8");
const app = createApp({ beforeRoutes: server => server.use(createPageMetadataRouter(shell)) });

function head(html: string) {
  return {
    canonical: html.match(/<link rel="canonical" href="([^"]+)"/)?.[1].replaceAll("&amp;", "&"),
    robots: html.match(/<meta name="robots" content="([^"]+)"/)?.[1],
  };
}
async function check(slug: string, state: string, canonical: string, robots: string, lang = "en") {
  const query = lang === "ar" ? "&lang=ar" : "";
  const page = await request(app).get("/shop?category=" + slug + query + "&utm_source=test");
  expect(page.status).toBe(200);
  expect(head(page.text)).toEqual({ canonical, robots });
  const api = await request(app).get("/api/v1/category-seo/" + slug);
  expect(api.status).toBe(200);
  expect(api.body.state.kind).toBe(state);
}

describe("category metadata", () => {
  beforeEach(resetDatabase);
  afterEach(restoreSqlFaults);

  it("distinguishes published, draft-only, empty, inactive and invalid categories", async () => {
    const trees = await fixtureTreesCategory();
    const url = "https://qleaves.qa/shop?category=trees";
    await check("trees", "empty", url, "noindex, follow");
    const draft = await insertProductFixture({ slug: "draft-tree", sku: "DRAFT-TREE", name: "Draft tree", description: "Draft", category: "Outdoor", light: "Indirect", priceQar: 10, published: false });
    await insertFixture("ProductCategory", { productId: draft.id, categoryId: trees.id, sortOrder: 1 });
    await check("trees", "empty", url, "noindex, follow");
    const live = await insertProductFixture({ slug: "live-tree", sku: "LIVE-TREE", name: "Live tree", description: "Live", category: "Outdoor", light: "Indirect", priceQar: 10, published: true });
    await insertFixture("ProductCategory", { productId: live.id, categoryId: trees.id, sortOrder: 1 });
    await check("trees", "populated", url, "index, follow");
    await check("trees", "populated", url + "&lang=ar", "index, follow", "ar");
    await fixtureWrite('UPDATE public."Category" SET "isActive"=false WHERE "id"=$1', [trees.id]);
    await check("trees", "inactive", url, "noindex, follow");
    await fixtureWrite('UPDATE public."Category" SET "isActive"=true WHERE "id"=$1', [trees.id]);
    await fixtureWrite('UPDATE public."Category" SET "isActive"=false WHERE "id"=$1', [trees.parentId]);
    await check("trees", "inactive", url + "&lang=ar", "noindex, follow", "ar");
    await check("not-a-category", "invalid", "https://qleaves.qa/shop", "noindex, follow");
  });

  it("does not infer an empty or invalid category when the database fails", async () => {
    await fixtureTreesCategory();
    failSqlOnce(sql => sql.includes("WITH RECURSIVE selected"), new Error("temporary"));
    const page = await request(app).get("/shop?category=trees&lang=ar&utm_source=test");
    expect(page.status).toBe(200);
    expect(head(page.text)).toEqual({ canonical: "https://qleaves.qa/shop?category=trees&lang=ar", robots: "index, follow" });
    failSqlOnce(sql => sql.includes("WITH RECURSIVE selected"), new Error("temporary"));
    expect((await request(app).get("/api/v1/category-seo/trees")).status).toBe(503);
  });
});
