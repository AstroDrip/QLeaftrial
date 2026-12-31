import assert from "node:assert/strict";
import { test } from "node:test";
import { assertStaticShellParity, collectAssetReferences, extractHomeBootstrap, verifyDeployment } from "./verify-render-static-build-parity.mjs";

function shell({ assets = ["/assets/index-a.js", "/assets/index-a.css"], generatedAt = "2026-12-21T00:00:00.000Z", price = 100 } = {}) {
  const links = assets.map(asset => asset.endsWith(".css") ? `<link rel="stylesheet" href="${asset}">` : `<script type="module" src="${asset}"></script>`).join("");
  const bootstrap = { version: "2026-12-20T00:00:00.000Z", generatedAt, productCount: 1, products: [{ id: "p1", slug: "plant", priceQar: price }] };
  return `<!doctype html><html lang="en"><head>${links}<script type="application/json" id="qleaves-home-bootstrap">${JSON.stringify(bootstrap)}</script></head><body><div id="root"></div></body></html>`;
}

test("collects only local Vite asset URLs and sorts them deterministically", () => {
  expectThrows(() => collectAssetReferences("<html></html>"));
  assert.deepEqual(collectAssetReferences(shell()), ["/assets/index-a.css", "/assets/index-a.js"]);
});

test("accepts matching shells when only the build-time generatedAt timestamp differs", () => {
  const result = assertStaticShellParity(shell(), shell({ generatedAt: "2026-12-21T00:00:03.000Z" }));
  assert.equal(result.assets.length, 2);
  assert.equal(result.productCount, 1);
});

test("rejects different hashed assets or different homepage bootstrap data", () => {
  assert.throws(() => assertStaticShellParity(shell(), shell({ assets: ["/assets/index-b.js", "/assets/index-a.css"] })), /different frontend asset files/);
  assert.throws(() => assertStaticShellParity(shell(), shell({ price: 120 })), /different homepage catalogue data/);
});

test("rejects a shell without a valid homepage bootstrap", () => {
  assert.throws(() => extractHomeBootstrap("<html><head></head></html>"), /missing qleaves-home-bootstrap/);
});

test("checks production metadata, bilingual project, product, category, story, invalid route and API responses", async () => {
  const bootstrap = shell();
  const page = (canonical, language = "en", type = "article") => `<!doctype html><html lang="${language}"><head><title>Fixture | QLeaves</title><meta name="description" content="Fixture description"><meta name="robots" content="index, follow"><meta property="og:title" content="Fixture | QLeaves"><meta property="og:description" content="Fixture description"><meta property="og:type" content="${type}"><meta property="og:url" content="${canonical}"><meta property="og:image" content="https://qleaves.qa/media/fixture.webp"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="Fixture | QLeaves"><meta name="twitter:description" content="Fixture description"><meta name="twitter:image" content="https://qleaves.qa/media/fixture.webp"><link rel="canonical" href="${canonical}">${collectAssetReferences(bootstrap).map(asset => asset.endsWith(".css") ? `<link rel="stylesheet" href="${asset}">` : `<script src="${asset}"></script>`).join("")}${extractHomeBootstrap(bootstrap) ? `<script type="application/json" id="qleaves-home-bootstrap">${JSON.stringify({ version: "v1", generatedAt: "2026-12-30T00:00:00.000Z", productCount: 1, products: [{ id: "p1", slug: "plant", priceQar: 100 }] })}</script>` : ""}</head><body><div id="root"></div></body></html>`;
  const projectEn = "https://qleaves.qa/green-spaces/office";
  const projectAr = `${projectEn}?lang=ar`;
  const projectEntry = `<url><loc>${projectEn}</loc><xhtml:link hreflang="en-QA" href="${projectEn}"/><xhtml:link hreflang="ar-QA" href="${projectAr}"/></url>`;
  const storyEntry = "<url><loc>https://qleaves.qa/green-spaces/story</loc></url>";
  const productEntry = "<url><loc>https://qleaves.qa/plants/plant</loc></url>";
  const categoryEntry = "<url><loc>https://qleaves.qa/shop?category=trees</loc></url>";
  let sitemap = `<?xml version="1.0"?><urlset>${projectEntry}${storyEntry}${productEntry}${categoryEntry}</urlset>`;
  const calls = [];
  const fetchMock = async (input, init = {}) => {
    const url = new URL(input); calls.push(`${init.method ?? "GET"} ${url.origin}${url.pathname}${url.search}`);
    const headers = {};
    if (url.hostname === "www.qleaves.qa") return new Response(null, { status: 308, headers: { location: "https://qleaves.qa/" } });
    if (url.pathname === "/sitemap.xml") return new Response(sitemap, { headers: { ...headers, "content-type": "application/xml" } });
    if (url.pathname === "/api/v1/health") return new Response(JSON.stringify({ status: "ok" }), { headers: { "content-type": "application/json" } });
    if (url.pathname === "/api/v1/ready") return new Response(JSON.stringify({ status: "ready", schema: "current" }), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
    if (url.pathname === "/robots.txt") return new Response("User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: https://qleaves.qa/sitemap.xml", { headers: { "content-type": "text/plain" } });
    if (url.pathname === "/api/v1/render-verification-missing-route") return new Response(JSON.stringify({}), { status: 404, headers: { "content-type": "application/json" } });
    if (url.pathname === "/assets/render-verification-missing.js") return new Response(null, { status: 404 });
    if (url.pathname.startsWith("/media/plants/")) return new Response(null, { status: 200, headers: { "content-type": "image/webp" } });
    if (url.pathname.startsWith("/assets/")) return new Response(null, { status: 200 });
    if (url.pathname === "/blog" || url.pathname === "/blog/render-verification-article") return new Response(null, { status: 308, headers: { location: url.pathname === "/blog" ? "/green-spaces" : "/green-spaces/render-verification-article?lang=ar" } });
    if (url.pathname.startsWith("/green-spaces/render-verification-missing-project-")) return new Response("missing", { status: 404, headers: { ...headers, "content-type": "text/html" } });
    if (url.pathname === "/") return new Response(page("https://qleaves.qa/", "en", "website"), { headers: { ...headers, "content-type": "text/html" } });
    if (url.pathname === "/ar") return new Response(page("https://qleaves.qa/ar", "ar", "website"), { headers: { ...headers, "content-type": "text/html" } });
    const canonical = url.pathname === "/green-spaces/office" ? projectEn + url.search
      : url.pathname === "/green-spaces" ? "https://qleaves.qa/green-spaces" + url.search
        : `https://qleaves.qa${url.pathname}${url.search}`;
    const lang = url.searchParams.get("lang") === "ar" ? "ar" : "en";
    const type = url.pathname.startsWith("/plants/") ? "product" : url.pathname.startsWith("/shop") && url.searchParams.has("category") ? "website" : "article";
    if (url.pathname === "/shop" && !url.searchParams.has("category")) return new Response(page(canonical, lang, "website"), { headers: { ...headers, "content-type": "text/html" } });
    if (url.pathname.startsWith("/green-spaces/") || url.pathname.startsWith("/plants/") || (url.pathname === "/shop" && url.searchParams.has("category")) || url.pathname === "/green-spaces") return new Response(page(canonical, lang, type), { headers: { ...headers, "content-type": "text/html" } });
    return new Response(page(canonical, lang, "website"), { headers: { ...headers, "content-type": "text/html" } });
  };

  await verifyDeployment("https://qleaves.qa", fetchMock, { apiOrigin: "https://qleaves-staging-api.onrender.com" });
  assert.ok(calls.includes(`GET https://qleaves.qa${projectAr.replace("https://qleaves.qa", "")}`));
  assert.ok(calls.includes(`GET https://qleaves-staging-api.onrender.com${projectAr.replace("https://qleaves.qa", "")}`));

  // An empty published editorial-story collection is valid; the checker must
  // still verify its required project, product and populated category pages.
  sitemap = sitemap.replace(storyEntry, "");
  calls.length = 0;
  await verifyDeployment("https://qleaves.qa", fetchMock, { apiOrigin: "https://qleaves-staging-api.onrender.com" });
  assert.ok(!calls.includes("GET https://qleaves.qa/green-spaces/story"));

  // Test-only content cannot be treated as an eligible published story.
  sitemap = sitemap.replace("</urlset>", "<url><loc>https://qleaves.qa/green-spaces/test-test</loc></url></urlset>");
  calls.length = 0;
  await verifyDeployment("https://qleaves.qa", fetchMock, { apiOrigin: "https://qleaves-staging-api.onrender.com" });
  assert.ok(!calls.includes("GET https://qleaves.qa/green-spaces/test-test"));

  const fullSitemap = sitemap;
  for (const missingEntry of [projectEntry, productEntry, categoryEntry]) {
    sitemap = fullSitemap.replace(missingEntry, "");
    await assert.rejects(() => verifyDeployment("https://qleaves.qa", fetchMock, { apiOrigin: "https://qleaves-staging-api.onrender.com" }), /project with Arabic alternate, a published product and a populated category/);
  }
});

function expectThrows(callback) { assert.throws(callback); }
