import { pathToFileURL } from "node:url";
import { verifyStaticCatalogue } from "./verify-render-static-catalogue.mjs";

function fail(message) { throw new Error(message); }

export function collectAssetReferences(html) {
  if (typeof html !== "string") fail("HTML response is not text");
  const assets = new Set();
  for (const match of html.matchAll(/\b(?:src|href)=["']([^"']+)["']/gi)) {
    const value = match[1];
    if (value.startsWith("/assets/")) assets.add(value);
  }
  const result = [...assets].sort();
  if (!result.length) fail("The HTML shell contains no local /assets references");
  return result;
}

export function extractHomeBootstrap(html) {
  const match = html.match(/<script\b(?=[^>]*\bid=["']qleaves-home-bootstrap["'])(?=[^>]*\btype=["']application\/json["'])[^>]*>([\s\S]*?)<\/script>/i);
  if (!match) fail("The HTML shell is missing qleaves-home-bootstrap");
  let value;
  try { value = JSON.parse(match[1]); } catch { fail("The HTML shell has invalid homepage bootstrap JSON"); }
  if (!value || typeof value.version !== "string" || typeof value.productCount !== "number" || !Array.isArray(value.products)) {
    fail("The HTML shell has an invalid homepage bootstrap payload");
  }
  return value;
}

export function assertStaticShellParity(staticHtml, apiHtml) {
  const staticAssets = collectAssetReferences(staticHtml);
  const apiAssets = collectAssetReferences(apiHtml);
  if (JSON.stringify(staticAssets) !== JSON.stringify(apiAssets)) {
    fail("Static Site and API shells reference different frontend asset files; redeploy both services from the same commit");
  }

  const staticBootstrap = extractHomeBootstrap(staticHtml);
  const apiBootstrap = extractHomeBootstrap(apiHtml);
  const normalize = value => {
    const { generatedAt: _generatedAt, ...stable } = value;
    return JSON.stringify(stable);
  };
  if (normalize(staticBootstrap) !== normalize(apiBootstrap)) {
    fail("Static Site and API shells contain different homepage catalogue data; rebuild and deploy both services from the same staging database state");
  }
  return { assets: staticAssets, productCount: staticBootstrap.productCount, catalogueVersion: staticBootstrap.version };
}

function canonicalOf(html) {
  const tag = html.match(/<link\b[^>]*\brel=["']canonical["'][^>]*>/i)?.[0];
  return tag?.match(/\bhref=["']([^"']+)["']/i)?.[1] ?? null;
}
function languageOf(html) {
  return html.match(/<html\b[^>]*\blang=["']([^"']+)["']/i)?.[1] ?? null;
}
async function readHtml(origin, path, fetchImplementation) {
  const response = await fetchImplementation(new URL(path, origin), { headers: { Accept: "text/html" }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) fail(`${path} returned HTTP ${response.status}`);
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/html")) fail(`${path} did not return HTML`);
  const robots = response.headers.get("x-robots-tag") ?? "";
  if (!/noindex/i.test(robots)) fail(`${path} is missing the staging noindex response header`);
  return response.text();
}

export async function verifyDeployment(originValue = process.env.QLEAVES_STAGING_ORIGIN, fetchImplementation = globalThis.fetch, options = {}) {
  if (typeof fetchImplementation !== "function") fail("A Fetch implementation is required to verify the Render deployment");
  if (!originValue) fail("Set QLEAVES_STAGING_ORIGIN to the public Render Static Site origin");
  let url;
  try { url = new URL(originValue); } catch { fail("QLEAVES_STAGING_ORIGIN must be a valid HTTPS origin"); }
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash || !url.hostname.endsWith(".onrender.com") || url.origin !== originValue) {
    fail("QLEAVES_STAGING_ORIGIN must be the exact HTTPS onrender.com Static Site origin without a path");
  }
  const origin = url.origin;
  const [staticHtml, arabicHtml, arabicShopHtml, greenSpacesHtml] = await Promise.all([
    readHtml(origin, "/", fetchImplementation),
    readHtml(origin, "/ar", fetchImplementation),
    readHtml(origin, "/shop?lang=ar", fetchImplementation),
    readHtml(origin, "/green-spaces", fetchImplementation),
  ]);
  if (languageOf(staticHtml) !== "en" || canonicalOf(staticHtml) !== "https://qleaves.qa/") {
    fail("The CDN homepage does not have the expected English language and canonical metadata");
  }
  if (languageOf(arabicHtml) !== "ar" || canonicalOf(arabicHtml) !== "https://qleaves.qa/ar") {
    fail("The /ar rewrite is not returning server-rendered Arabic homepage metadata");
  }
  if (languageOf(arabicShopHtml) !== "ar" || canonicalOf(arabicShopHtml) !== "https://qleaves.qa/shop?lang=ar") {
    fail("The /shop rewrite did not preserve ?lang=ar through to the API metadata router");
  }
  if (languageOf(greenSpacesHtml) !== "en" || canonicalOf(greenSpacesHtml) !== "https://qleaves.qa/green-spaces") {
    fail("The current Green Spaces landing page did not receive server-rendered metadata");
  }

  const parity = assertStaticShellParity(staticHtml, arabicHtml);
  let catalogueParity = null;
  if (options.verifyStaticCatalogue === true) {
    catalogueParity = await verifyStaticCatalogue(origin, extractHomeBootstrap(staticHtml), fetchImplementation);
    if (catalogueParity.version !== parity.catalogueVersion || catalogueParity.productCount !== parity.productCount) {
      fail("The CDN catalogue endpoint does not match the Static Site homepage bootstrap");
    }
  }

  const healthResponse = await fetchImplementation(new URL("/api/v1/health", origin), { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
  if (!healthResponse.ok || !(healthResponse.headers.get("content-type") ?? "").includes("application/json")) {
    fail(`/api/v1/health returned HTTP ${healthResponse.status} or a non-JSON response`);
  }
  const health = await healthResponse.json();
  if (health?.status !== "ok") fail("The rewritten API health endpoint did not return status=ok");

  const missingApi = await fetchImplementation(new URL("/api/v1/render-verification-missing-route", origin), { headers: { Accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(15000) });
  if (missingApi.status !== 404 || !(missingApi.headers.get("content-type") ?? "").includes("application/json")) {
    fail("An unknown /api route did not return a JSON 404");
  }
  const missingAsset = await fetchImplementation(new URL("/assets/render-verification-missing.js", origin), { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(15000) });
  if (missingAsset.status !== 404) fail("A missing static JavaScript asset did not return a real 404");
  for (const [legacy, destination] of [["/blog", "/green-spaces"], ["/blog/render-verification-article?lang=ar", "/green-spaces/render-verification-article?lang=ar"]]) {
    const redirected = await fetchImplementation(new URL(legacy, origin), { headers: { Accept: "text/html" }, redirect: "manual", signal: AbortSignal.timeout(15000) });
    if (redirected.status !== 308 || redirected.headers.get("location") !== destination) {
      fail(`Legacy route ${legacy} did not permanently redirect to ${destination}`);
    }
  }

  for (const asset of parity.assets) {
    const response = await fetchImplementation(new URL(asset, origin), { method: "HEAD", signal: AbortSignal.timeout(15000) });
    if (!response.ok) fail(`Static asset ${asset} returned HTTP ${response.status}`);
  }
  const legacyImageAliases = [
    "/media/plants/house-plant.jpg",
    "/media/plants/fiddle-leaf-fig.jpg",
    "/media/plants/snake-plant.jpg",
    "/media/plants/monstera-deliciosa.jpg",
    "/media/plants/aloe-vera.jpg",
    "/media/plants/peace-lily.jpg",
  ];
  for (const alias of legacyImageAliases) {
    const response = await fetchImplementation(new URL(alias, origin), { method: "HEAD", signal: AbortSignal.timeout(15000) });
    if (!response.ok || !(response.headers.get("content-type") ?? "").includes("image/webp")) {
      fail(`Legacy image route ${alias} did not resolve to an image/webp response`);
    }
  }
  console.log(`Render static/API parity passed: ${parity.assets.length} asset references, ${legacyImageAliases.length} legacy image routes, ${parity.productCount} homepage products, catalogue ${parity.catalogueVersion}`);
  return parity;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  verifyDeployment(undefined, globalThis.fetch, { verifyStaticCatalogue: true }).catch(error => {
    console.error(error instanceof Error ? error.message : "Render static/API parity check failed");
    process.exitCode = 1;
  });
}
