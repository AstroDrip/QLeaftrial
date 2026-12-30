import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyDeployment } from "./verify-render-static-build-parity.mjs";

const origin = "https://qleaves-staging-web.onrender.com";
const version = "2026-12-21T12:00:00.000Z";
const generatedAt = "2026-12-21T12:01:00.000Z";
const bootstrap = {
  version, generatedAt, productCount: 1, categoryCounts: { indoor: 1 }, categoryLabelsAr: {},
  products: [{ id: "p1", slug: "p1", name: "Plant 1", category: "indoor", priceQar: 0 }],
};
const catalogue = {
  version, generatedAt, productCount: 1,
  products: [{ id: "p1", slug: "p1", name: "Plant 1", category: "indoor", priceQar: 0, featured: false, description: "", media: [], image: null }],
};
function makeResponse(body, { status = 200, contentType = "text/html; charset=utf-8", cacheControl = null, robots = "noindex, nofollow", location = null } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: name => ({
      "content-type": contentType,
      "x-robots-tag": robots,
      "cache-control": cacheControl,
      location,
    }[name.toLowerCase()] ?? null) },
    text: async () => body,
    json: async () => body,
  };
}
function shell({ language = "en", canonical = "https://qleaves.qa/" } = {}) {
  return `<!doctype html><html lang="${language}"><head><link rel="canonical" href="${canonical}"><script type="application/json" id="qleaves-home-bootstrap">${JSON.stringify(bootstrap)}</script><script type="module" src="/assets/app.js"></script></head><body></body></html>`;
}

function makeFetch({ catalogueResponse } = {}) {
  const requests = [];
  const fetch = async (input, options = {}) => {
    const url = new URL(String(input));
    requests.push({ path: url.pathname, method: options.method ?? "GET" });
    if (url.pathname === "/" && (options.method ?? "GET") === "GET") return makeResponse(shell());
    if (url.pathname === "/ar") return makeResponse(shell({ language: "ar", canonical: "https://qleaves.qa/ar" }));
    if (url.pathname === "/shop") return makeResponse(shell({ language: "ar", canonical: "https://qleaves.qa/shop?lang=ar" }));
    if (url.pathname === "/green-spaces") return makeResponse(shell({ canonical: "https://qleaves.qa/green-spaces" }));
    if (url.pathname === "/blog") return makeResponse("", { status: 308, location: "/green-spaces" });
    if (url.pathname === "/blog/render-verification-article") return makeResponse("", { status: 308, location: "/green-spaces/render-verification-article?lang=ar" });
    if (url.pathname === "/api/v1/render-verification-missing-route") return makeResponse({ error: { code: "NOT_FOUND" } }, { status: 404, contentType: "application/json; charset=utf-8" });
    if (url.pathname === "/assets/render-verification-missing.js") return makeResponse("", { status: 404 });
    if (url.pathname === "/catalogue/catalogue.json") return catalogueResponse ?? makeResponse(catalogue, { contentType: "application/json; charset=utf-8", cacheControl: "public, max-age=60, stale-while-revalidate=86400" });
    if (url.pathname === "/api/v1/health") return makeResponse({ status: "ok" }, { contentType: "application/json; charset=utf-8" });
    if (url.pathname === "/assets/app.js") return makeResponse("", { contentType: "application/javascript" });
    if (url.pathname.startsWith("/media/plants/") && url.pathname.endsWith(".jpg")) return makeResponse("", { contentType: "image/webp" });
    throw new Error(`Unexpected request ${options.method ?? "GET"} ${url.pathname}`);
  };
  return { fetch, requests };
}

test("deployment command includes published catalogue verification", async () => {
  const mock = makeFetch();
  const result = await verifyDeployment(origin, mock.fetch, { verifyStaticCatalogue: true });
  assert.equal(result.productCount, 1);
  assert.equal(result.catalogueVersion, version);
  assert.ok(mock.requests.some(item => item.path === "/catalogue/catalogue.json" && item.method === "GET"));
});

test("deployment command fails when the published catalogue is absent", async () => {
  const mock = makeFetch({ catalogueResponse: makeResponse({}, { status: 404, contentType: "text/html" }) });
  await assert.rejects(() => verifyDeployment(origin, mock.fetch, { verifyStaticCatalogue: true }), /catalogue.json returned HTTP 404/);
});
