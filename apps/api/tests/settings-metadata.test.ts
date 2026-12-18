import { readFile } from "node:fs/promises";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { createPageMetadataRouter } from "../src/modules/seo/page-metadata";
import * as settings from "../src/modules/seo/optional-settings";
import { resetDatabase } from "./helpers";
import { insertFixture, insertProductFixture } from "./sql-fixtures";

describe("product metadata with optional settings unavailable", () => {
  beforeEach(resetDatabase);
  afterEach(() => vi.restoreAllMocks());

  it("returns core product and review metadata after a delayed settings fallback", async () => {
    const product = await insertProductFixture({ slug: "settings-delay-plant", sku: "SETTINGS-DELAY",
      name: "Test plant", description: "Plant description", category: "Indoor", light: "Indirect", priceQar: 100, published: true });
    await insertFixture("Review", { productId: product.id, customerName: "Test customer", body: "Published review", rating: 5, published: true });
    const lookup = vi.spyOn(settings, "optionalOrderingSetting")
      .mockImplementation(() => new Promise(resolve => setTimeout(() => resolve(null), 20)));
    const app = createApp({ beforeRoutes: server => server.use(createPageMetadataRouter(
      () => readFile(new URL("../../web/index.html", import.meta.url), "utf8"),
    )) });
    const response = await request(app).get("/plants/settings-delay-plant");
    expect(response.status).toBe(200);
    expect(lookup).toHaveBeenCalledOnce();
    const graph = JSON.parse(response.text.match(/<script type="application\/ld\+json" data-qleaves-seo="true">([\s\S]*?)<\/script>/)?.[1] ?? "[]");
    const plant = graph.find((entity: { "@type": string }) => entity["@type"] === "Product");
    expect(plant).toMatchObject({ name: "Test plant", aggregateRating: { reviewCount: 1, ratingValue: 5 } });
    expect(plant).not.toHaveProperty("offers");
  });
});
