import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { expect, it } from "vitest";
import { createApp } from "../src/app";
import { mountLegacyBlogRedirects, mountStandaloneShellFallback, mountStandaloneStorefront, setStandaloneHeaders } from "../src/standalone-storefront";

it("permanently redirects legacy Blog URLs to Green Spaces and preserves query strings", async () => {
  const app = createApp({ beforeRoutes: mountLegacyBlogRedirects });
  await request(app).get("/blog").expect(308).expect("Location", "/green-spaces");
  await request(app).get("/blog/example-article?lang=ar").expect(308).expect("Location", "/green-spaces/example-article?lang=ar");
});

it("serves direct SPA routes and static assets alongside the API", async () => {
  const directory = mkdtempSync(join(tmpdir(), "qleaves-standalone-"));
  try {
    mkdirSync(join(directory, "assets"));
    mkdirSync(join(directory, "media", "plants"), { recursive: true });
    writeFileSync(join(directory, "index.html"), "<title>QLeaves fixture</title>");
    writeFileSync(join(directory, "assets", "index-hash.js"), "export {};");
    writeFileSync(join(directory, "media", "plants", "schefflera-640.webp"), "fixture");
    const app = createApp({ beforeRoutes: setStandaloneHeaders });
    mountStandaloneStorefront(app, directory);
    for (const path of ["/", "/shop", "/plants/dieffenbachia-upright", "/admin"]) {
      await request(app).get(path).expect(200).expect("Cache-Control", "no-cache").expect(/QLeaves fixture/);
    }
    await request(app).get("/assets/index-hash.js").expect(200).expect("Cache-Control", /immutable/);
    await request(app).get("/assets/missing.js").expect(404);
    await request(app).get("/media/plants/house-plant.jpg").expect(200).expect("Content-Type", /image\/webp/);
    await request(app).get("/api/v1/missing").expect(404).expect("Content-Type", /json/);
    await request(app).get("/api/v1/health").expect(200).expect("X-Content-Type-Options", "nosniff");
    expect((await request(app).get("/invoice/test")).headers["referrer-policy"]).toBe("no-referrer");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
it("serves only browser page navigations from the split-host SPA shell and preserves missing-asset 404s", async () => {
  const directory = mkdtempSync(join(tmpdir(), "qleaves-shell-fallback-"));
  try {
    writeFileSync(join(directory, "index.html"), "<title>QLeaves split shell</title>");
    const app = createApp({ beforeRoutes: setStandaloneHeaders });
    mountStandaloneShellFallback(app, directory);

    const validRoutes = [
      "/", "/ar", "/review", "/shop", "/plants/dieffenbachia-upright",
      "/cart", "/checkout", "/order/test-order", "/invoice/test",
      "/privacy", "/terms", "/shipping-returns", "/about", "/services",
      "/blog", "/blog/example-article", "/admin", "/admin/login",
      "/admin/products", "/admin/orders", "/admin/sales", "/admin/invoices",
      "/admin/invoices/test-order", "/admin/reviews", "/admin/blog", "/admin/unknown/deep",
    ];
    for (const path of validRoutes) {
      const response = await request(app).get(path).set("Accept", "text/html").expect(200);
      expect(response.text).toContain("QLeaves split shell");
      expect(response.headers["cache-control"]).toBe("no-cache");
    }

    const unknownPage = await request(app)
      .get("/this-page-does-not-exist")
      .set("Accept", "text/html")
      .expect(404);
    expect(unknownPage.text).toContain("QLeaves split shell");
    expect(unknownPage.headers["cache-control"]).toBe("no-cache");

    await request(app).get("/assets/missing.js").set("Accept", "*/*").expect(404);
    await request(app).get("/assets/missing.css").set("Accept", "text/css").expect(404);
    await request(app).get("/not-a-page").set("Accept", "application/json").expect(404);
    await request(app).get("/invoice/test").set("Accept", "text/html").expect("Referrer-Policy", "no-referrer");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});