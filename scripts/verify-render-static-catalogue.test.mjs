import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyStaticCatalogue } from "./verify-render-static-catalogue.mjs";

const origin = "https://qleaves-staging-web.onrender.com";
const version = "2026-12-21T12:00:00.000Z";
const generatedAt = "2026-12-21T12:01:00.000Z";
const catalogue = {
  version, generatedAt, productCount: 2,
  products: [
    { id: "a", slug: "a", name: "A", category: "indoor", priceQar: 0, featured: false, description: "", media: [], image: null },
    { id: "b", slug: "b", name: "B", category: "indoor", priceQar: 50, featured: false, description: "", media: [], image: null },
  ],
};
const bootstrap = {
  version, generatedAt, productCount: 2, categoryCounts: { indoor: 2 }, categoryLabelsAr: {},
  products: [{ id: "b", slug: "b", name: "B", category: "indoor", priceQar: 50 }],
};
function response(body, { status = 200, contentType = "application/json; charset=utf-8", cacheControl = "public, max-age=60, stale-while-revalidate=86400" } = {}) {
  return { ok: status >= 200 && status < 300, status, headers: { get: name => ({ "content-type": contentType, "cache-control": cacheControl }[name.toLowerCase()] ?? null) }, json: async () => body };
}

test("requests the full catalogue as JSON and checks it against the homepage bootstrap", async () => {
  let requested;
  const result = await verifyStaticCatalogue(origin, bootstrap, async (url, options) => {
    requested = { url: String(url), options };
    return response(catalogue);
  });
  assert.equal(requested.url, `${origin}/catalogue/catalogue.json`);
  assert.equal(requested.options.headers.Accept, "application/json");
  assert.deepEqual(result, { version, productCount: 2, homepageProductCount: 1 });
});

test("rejects missing, non-JSON, invalid-cache and malformed static catalogue responses", async () => {
  await assert.rejects(() => verifyStaticCatalogue(origin, bootstrap, async () => response({}, { status: 404 })), /HTTP 404/);
  await assert.rejects(() => verifyStaticCatalogue(origin, bootstrap, async () => response(catalogue, { contentType: "text/html" })), /application\/json/);
  await assert.rejects(() => verifyStaticCatalogue(origin, bootstrap, async () => response(catalogue, { cacheControl: "no-cache" })), /cache policy/);
  await assert.rejects(() => verifyStaticCatalogue(origin, bootstrap, async () => ({ ...response(null), json: async () => { throw new Error("bad json"); } })), /valid JSON/);
  await assert.rejects(() => verifyStaticCatalogue(origin, bootstrap, async () => { throw new Error("network failure"); }), /Request to \/catalogue\/catalogue.json failed/);
});

test("rejects a catalogue whose count or version differs from the homepage", async () => {
  await assert.rejects(() => verifyStaticCatalogue(origin, bootstrap, async () => response({ ...catalogue, productCount: 1 })), /productCount does not match/);
  await assert.rejects(() => verifyStaticCatalogue(origin, bootstrap, async () => response({ ...catalogue, version: "2026-12-20T00:00:00.000Z" })), /version does not match/);
});
