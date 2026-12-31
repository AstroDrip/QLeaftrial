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
    fail("Static Site and API shells contain different homepage catalogue data; rebuild and deploy both services from the same production database state");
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
function htmlDecode(value) {
  return value.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}
function attributeOf(html, key, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = html.match(new RegExp(`<meta ${key}=["']${escaped}["'][^>]*\\bcontent=["']([^"']*)["']`, "i"));
  return match ? htmlDecode(match[1]) : null;
}
function assertPageMetadata(html, expectedCanonical, expectedType) {
  const title = html.match(/<title>([\s\S]*?)<\/title>/i)?.[1];
  const description = attributeOf(html, "name", "description");
  if (!title?.trim() || !description?.trim()) fail(`${expectedCanonical} is missing a non-empty title or description`);
  if (canonicalOf(html) !== expectedCanonical) fail(`${expectedCanonical} has an incorrect canonical URL`);
  if (/noindex/i.test(attributeOf(html, "name", "robots") ?? "")) fail(`${expectedCanonical} has a noindex meta directive`);
  if (/https:\/\/[^"'\s]+\.(?:onrender\.com|vercel\.app)/i.test(html.split(/<\/head>/i)[0] ?? "")) fail(`${expectedCanonical} exposes a Render or Vercel hostname in its document head`);
  if (attributeOf(html, "property", "og:url") !== expectedCanonical) fail(`${expectedCanonical} has an incorrect og:url`);
  if (!attributeOf(html, "property", "og:title") || !attributeOf(html, "property", "og:description")) fail(`${expectedCanonical} is missing Open Graph title or description`);
  if (attributeOf(html, "property", "og:type") !== expectedType) fail(`${expectedCanonical} has an incorrect og:type`);
  const image = attributeOf(html, "property", "og:image");
  if (!image?.startsWith("https://qleaves.qa/")) fail(`${expectedCanonical} has an invalid Open Graph image`);
  if (attributeOf(html, "name", "twitter:card") !== "summary_large_image" || !attributeOf(html, "name", "twitter:title") || !attributeOf(html, "name", "twitter:description") || attributeOf(html, "name", "twitter:image") !== image) {
    fail(`${expectedCanonical} is missing correct Twitter card metadata`);
  }
}
function sitemapPages(xml) {
  const decode = htmlDecode;
  return [...xml.matchAll(/<url>([\s\S]*?)<\/url>/gi)].map(([, block]) => {
    const loc = block.match(/<loc>([\s\S]*?)<\/loc>/i)?.[1];
    if (!loc) return null;
    const alternates = Object.fromEntries([...block.matchAll(/hreflang="([^"]+)" href="([^"]+)"/gi)].map(([, lang, href]) => [lang, decode(href)]));
    return { loc: decode(loc), alternates };
  }).filter(Boolean);
}
async function readHtml(origin, path, fetchImplementation) {
  const response = await fetchImplementation(new URL(path, origin), { headers: { Accept: "text/html" }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) fail(`${path} returned HTTP ${response.status}`);
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/html")) fail(`${path} did not return HTML`);
  if (/noindex/i.test(response.headers.get("x-robots-tag") ?? "")) fail(`${path} is blocked from production indexing by X-Robots-Tag`);
  return response.text();
}

export async function verifyDeployment(originValue = process.env.QLEAVES_RENDER_PUBLIC_ORIGIN ?? "https://qleaves.qa", fetchImplementation = globalThis.fetch, options = {}) {
  if (typeof fetchImplementation !== "function") fail("A Fetch implementation is required to verify the Render deployment");
  let url;
  try { url = new URL(originValue); } catch { fail("QLEAVES_RENDER_PUBLIC_ORIGIN must be a valid HTTPS origin"); }
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash || url.origin !== originValue || url.origin !== "https://qleaves.qa") {
    fail("QLEAVES_RENDER_PUBLIC_ORIGIN must be https://qleaves.qa without a path");
  }
  const origin = url.origin;
  const apiOriginValue = options.apiOrigin ?? process.env.QLEAVES_RENDER_API_ORIGIN ?? "https://qleaves-staging-api.onrender.com";
  let apiUrl;
  try { apiUrl = new URL(apiOriginValue); } catch { fail("QLEAVES_RENDER_API_ORIGIN must be a valid HTTPS origin"); }
  if (apiUrl.protocol !== "https:" || apiUrl.username || apiUrl.password || apiUrl.pathname !== "/" || apiUrl.search || apiUrl.hash || apiUrl.origin !== apiOriginValue) {
    fail("QLEAVES_RENDER_API_ORIGIN must be an exact HTTPS API origin without a path");
  }
  const [staticHtml, arabicHtml, arabicShopHtml, greenSpacesHtml] = await Promise.all([
    readHtml(origin, "/", fetchImplementation),
    readHtml(origin, "/ar", fetchImplementation),
    readHtml(origin, "/shop?lang=ar", fetchImplementation),
    readHtml(origin, "/green-spaces", fetchImplementation),
  ]);
  if (languageOf(staticHtml) !== "en" || canonicalOf(staticHtml) !== "https://qleaves.qa/") {
    fail("The CDN homepage does not have the expected English language and canonical metadata");
  }
  assertPageMetadata(staticHtml, "https://qleaves.qa/", "website");
  if (languageOf(arabicHtml) !== "ar" || canonicalOf(arabicHtml) !== "https://qleaves.qa/ar") {
    fail("The /ar rewrite is not returning server-rendered Arabic homepage metadata");
  }
  if (languageOf(arabicShopHtml) !== "ar" || canonicalOf(arabicShopHtml) !== "https://qleaves.qa/shop?lang=ar") {
    fail("The /shop rewrite did not preserve ?lang=ar through to the API metadata router");
  }
  if (languageOf(greenSpacesHtml) !== "en" || canonicalOf(greenSpacesHtml) !== "https://qleaves.qa/green-spaces") {
    fail("The current Green Spaces landing page did not receive server-rendered metadata");
  }
  const arabicGreenSpacesHtml = await readHtml(origin, "/green-spaces?lang=ar", fetchImplementation);
  if (languageOf(arabicGreenSpacesHtml) !== "ar" || canonicalOf(arabicGreenSpacesHtml) !== "https://qleaves.qa/green-spaces?lang=ar") fail("Arabic Green Spaces landing metadata or canonical is incorrect");

  const sitemapResponse = await fetchImplementation(new URL("/sitemap.xml", origin), { headers: { Accept: "application/xml" }, signal: AbortSignal.timeout(15000) });
  if (!sitemapResponse.ok || !(sitemapResponse.headers.get("content-type") ?? "").includes("application/xml") || /noindex/i.test(sitemapResponse.headers.get("x-robots-tag") ?? "")) fail("The production sitemap is unavailable, invalidly typed, or blocked from indexing");
  const pages = sitemapPages(await sitemapResponse.text());
  for (const page of pages) {
    for (const value of [page.loc, ...Object.values(page.alternates)]) {
      const target = new URL(value);
      if (target.origin !== "https://qleaves.qa") fail(`Sitemap entry ${value} does not use the production canonical origin`);
    }
  }
  const projectEntry = pages.find(item => item?.loc.startsWith("https://qleaves.qa/green-spaces/") && item.alternates["ar-QA"]);
  const storyEntry = pages.find(item => item?.loc.startsWith("https://qleaves.qa/green-spaces/") && !item.alternates["ar-QA"] && !/\/test-test(?:$|[?#])/.test(item.loc));
  const productEntry = pages.find(item => item?.loc.startsWith("https://qleaves.qa/plants/"));
  const categoryEntry = pages.find(item => item?.loc.startsWith("https://qleaves.qa/shop?category="));
  if (!projectEntry || !productEntry || !categoryEntry) fail("The sitemap must expose a project with Arabic alternate, a published product and a populated category for Render parity checks");
  const relative = value => { const page = new URL(value); return page.pathname + page.search; };
  const projectPath = relative(projectEntry.loc);
  const arabicProjectPath = relative(projectEntry.alternates["ar-QA"]);
  const productPath = relative(productEntry.loc);
  const categoryPath = relative(categoryEntry.loc);
  const projectEn = await readHtml(origin, projectPath, fetchImplementation);
  const projectAr = await readHtml(origin, arabicProjectPath, fetchImplementation);
  const productHtml = await readHtml(origin, productPath, fetchImplementation);
  const categoryHtml = await readHtml(origin, categoryPath, fetchImplementation);
  assertPageMetadata(projectEn, projectEntry.loc, "article");
  assertPageMetadata(projectAr, projectEntry.alternates["ar-QA"], "article");
  assertPageMetadata(productHtml, productEntry.loc, "product");
  assertPageMetadata(categoryHtml, categoryEntry.loc, "website");
  if (storyEntry) {
    const storyPath = relative(storyEntry.loc);
    const storyHtml = await readHtml(origin, storyPath, fetchImplementation);
    assertPageMetadata(storyHtml, storyEntry.loc, "article");
  }
  if (languageOf(projectAr) !== "ar") fail("The Arabic project page did not receive Arabic server metadata");

  const directApiProject = await readHtml(apiUrl.origin, arabicProjectPath, fetchImplementation);
  assertPageMetadata(directApiProject, projectEntry.alternates["ar-QA"], "article");
  if (languageOf(directApiProject) !== "ar") fail("Direct API-host Arabic project metadata is incorrect");
  if (/https:\/\/[^" ]+\.(?:onrender\.com|vercel\.app)/i.test(directApiProject)) fail("The API-host project HTML contains a deployment hostname in public metadata");
  const missingProject = await fetchImplementation(new URL(`/green-spaces/render-verification-missing-project-${Date.now().toString(36)}`, origin), { headers: { Accept: "text/html" }, redirect: "manual", signal: AbortSignal.timeout(15000) });
  if (missingProject.status !== 404) fail("An invalid Green Spaces project route did not return a real 404");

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
  const readyResponse = await fetchImplementation(new URL("/api/v1/ready", origin), { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
  if (!readyResponse.ok || !(readyResponse.headers.get("content-type") ?? "").includes("application/json") || /public\s*,?\s*max-age/i.test(readyResponse.headers.get("cache-control") ?? "")) {
    fail(`/api/v1/ready returned HTTP ${readyResponse.status} or an invalid cache policy`);
  }
  const readiness = await readyResponse.json();
  if (readiness?.status !== "ready" || readiness?.schema !== "current") fail("The rewritten API readiness endpoint did not confirm the current database schema");
  const directReady = await fetchImplementation(new URL("/api/v1/ready", apiUrl.origin), { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
  if (!directReady.ok || !(directReady.headers.get("content-type") ?? "").includes("application/json")) fail("The direct API readiness endpoint did not return JSON success");
  const directReadiness = await directReady.json();
  if (directReadiness?.status !== "ready" || directReadiness?.schema !== "current") fail("The direct API did not confirm the current database schema");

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
    if (/\.js(?:\?|$)/i.test(asset)) {
      const body = await fetchImplementation(new URL(asset, origin), { signal: AbortSignal.timeout(15000) }).then(result => result.text());
      if (/-----BEGIN (?:RSA |EC )?PRIVATE KEY-----|postgres(?:ql)?:\/\/[^\s"']+|SUPABASE_SECRET_KEY|sb_secret_/i.test(body)) fail(`Static asset ${asset} appears to expose a server secret`);
    }
  }
  const robotsResponse = await fetchImplementation(new URL("/robots.txt", origin), { signal: AbortSignal.timeout(15000) });
  const robots = await robotsResponse.text();
  if (!robotsResponse.ok || !/^User-agent:\s*\*\s*$/im.test(robots) || !/^Allow:\s*\/\s*$/im.test(robots) || /^Disallow:\s*\/\s*$/im.test(robots) || !/Sitemap:\s*https:\/\/qleaves\.qa\/sitemap\.xml/i.test(robots)) {
    fail("robots.txt does not allow public crawling and point to the production sitemap");
  }
  const www = await fetchImplementation(new URL("https://www.qleaves.qa/"), { redirect: "manual", signal: AbortSignal.timeout(15000) });
  if (![301, 308].includes(www.status) || www.headers.get("location") !== "https://qleaves.qa/") fail("www.qleaves.qa does not permanently redirect to the apex domain");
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
  console.log(`Render production parity passed: SEO metadata for project EN/AR, product, category${storyEntry ? " and story" : " (no published story present)"}; public indexing headers; ${parity.assets.length} assets; ${legacyImageAliases.length} legacy image routes; ${parity.productCount} homepage products; catalogue ${parity.catalogueVersion}`);
  return parity;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  verifyDeployment(undefined, globalThis.fetch, { verifyStaticCatalogue: true }).catch(error => {
    console.error(error instanceof Error ? error.message : "Render static/API parity check failed");
    process.exitCode = 1;
  });
}
