import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyDeployment } from "./verify-render-static-build-parity.mjs";

const origin = "https://qleaves.qa";
const apiOrigin = "https://qleaves-staging-api.onrender.com";
const version = "2026-12-21T12:00:00.000Z";
const generatedAt = "2026-12-21T12:01:00.000Z";
const bootstrap = {
  version, generatedAt, productCount: 1, categoryCounts: { indoor: 1 }, categoryLabelsAr: {},
  products: [{ id: "p1", slug: "plant", name: "Plant 1", category: "indoor", priceQar: 0 }],
};
const catalogue = {
  version, generatedAt, productCount: 1,
  products: [{ id: "p1", slug: "plant", name: "Plant 1", category: "indoor", priceQar: 0, featured: false, description: "", media: [], image: null }],
};
const projectEn = `${origin}/green-spaces/office`;
const projectAr = `${projectEn}?lang=ar`;
const sitemap = `<?xml version="1.0"?><urlset><url><loc>${projectEn}</loc><xhtml:link hreflang="en-QA" href="${projectEn}"/><xhtml:link hreflang="ar-QA" href="${projectAr}"/></url><url><loc>${origin}/green-spaces/story</loc></url><url><loc>${origin}/plants/plant</loc></url><url><loc>${origin}/shop?category=trees</loc></url></urlset>`;

function response(body, { status = 200, contentType = "text/html; charset=utf-8", cacheControl = null, location = null } = {}) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": contentType, ...(cacheControl ? { "cache-control": cacheControl } : {}), ...(location ? { location } : {}) } });
}
function shell({ language = "en", canonical = `${origin}/`, type = "website" } = {}) {
  const title = "Fixture | QLeaves", description = "Fixture description", image = `${origin}/brand/qleaves-share-life-in-every-leaf.svg`;
  return `<!doctype html><html lang="${language}" dir="${language === "ar" ? "rtl" : "ltr"}"><head><title>${title}</title><meta name="description" content="${description}"><meta name="robots" content="index, follow"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><meta property="og:type" content="${type}"><meta property="og:url" content="${canonical}"><meta property="og:image" content="${image}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${description}"><meta name="twitter:image" content="${image}"><link rel="canonical" href="${canonical}"><link rel="stylesheet" href="/assets/app.css"><script type="module" src="/assets/app.js"></script><script type="application/json" id="qleaves-home-bootstrap">${JSON.stringify(bootstrap)}</script></head><body></body></html>`;
}
function makeFetch({ catalogueResponse } = {}) {
  const requests = [];
  const fetch = async (input, options = {}) => {
    const url = new URL(String(input));
    requests.push({ origin: url.origin, path: url.pathname + url.search, method: options.method ?? "GET" });
    if (url.hostname === "www.qleaves.qa") return response("", { status: 308, location: "https://qleaves.qa/" });
    if (url.pathname === "/robots.txt") return response("User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: https://qleaves.qa/sitemap.xml", { contentType: "text/plain" });
    if (url.pathname === "/sitemap.xml") return response(sitemap, { contentType: "application/xml" });
    if (url.pathname === "/api/v1/health") return response({ status: "ok" }, { contentType: "application/json" });
    if (url.pathname === "/api/v1/ready") return response({ status: "ready", schema: "current" }, { contentType: "application/json", cacheControl: "no-store" });
    if (url.pathname.startsWith("/api/v1/render-verification-missing-route")) return response({ error: { code: "NOT_FOUND" } }, { status: 404, contentType: "application/json" });
    if (url.pathname === "/assets/render-verification-missing.js") return response("", { status: 404 });
    if (url.pathname === "/catalogue/catalogue.json") return catalogueResponse ?? response(catalogue, { contentType: "application/json", cacheControl: "public, max-age=60, stale-while-revalidate=86400" });
    if (url.pathname.startsWith("/assets/")) return response("", { contentType: url.pathname.endsWith(".css") ? "text/css" : "application/javascript" });
    if (url.pathname.startsWith("/media/plants/") && url.pathname.endsWith(".jpg")) return response("", { contentType: "image/webp" });
    if (url.pathname === "/blog" || url.pathname === "/blog/render-verification-article") return response("", { status: 308, location: url.pathname === "/blog" ? "/green-spaces" : "/green-spaces/render-verification-article?lang=ar" });
    if (url.pathname.startsWith("/green-spaces/render-verification-missing-project-")) return response("missing", { status: 404 });
    if (url.pathname === "/") return response(shell());
    if (url.pathname === "/ar") return response(shell({ language: "ar", canonical: `${origin}/ar` }));
    const canonical = url.pathname === "/green-spaces/office" ? projectEn + url.search : `${origin}${url.pathname}${url.search}`;
    const language = url.searchParams.get("lang") === "ar" ? "ar" : "en";
    const type = url.pathname.startsWith("/plants/") ? "product" : url.pathname.startsWith("/green-spaces") ? "article" : "website";
    if (url.pathname === "/green-spaces" || url.pathname.startsWith("/green-spaces/") || url.pathname.startsWith("/plants/") || url.pathname === "/shop") return response(shell({ language, canonical, type }));
    return response(shell({ canonical }));
  };
  return { fetch, requests };
}

test("production parity verifies the full route set and published catalogue", async () => {
  const mock = makeFetch();
  const result = await verifyDeployment(origin, mock.fetch, { apiOrigin, verifyStaticCatalogue: true });
  assert.equal(result.productCount, 1);
  assert.equal(result.catalogueVersion, version);
  assert.ok(mock.requests.some(item => item.path === "/catalogue/catalogue.json" && item.method === "GET"));
  assert.ok(mock.requests.some(item => item.origin === apiOrigin && item.path === "/green-spaces/office?lang=ar"));
});

test("production parity fails when the published catalogue is absent", async () => {
  const mock = makeFetch({ catalogueResponse: response({}, { status: 404 }) });
  await assert.rejects(() => verifyDeployment(origin, mock.fetch, { apiOrigin, verifyStaticCatalogue: true }), /catalogue.json returned HTTP 404/);
});
