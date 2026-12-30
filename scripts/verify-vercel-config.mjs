import { access, readFile } from "node:fs/promises";

const config = JSON.parse(
  await readFile(new URL("../vercel.json", import.meta.url), "utf8"),
);

const packageJson = JSON.parse(
  await readFile(new URL("../package.json", import.meta.url), "utf8"),
);

const problems = [];

if (packageJson.type !== "module") {
  problems.push(
    'Root package.json must set "type": "module" so the Vercel function can import the ESM Express app',
  );
}
if (config.$schema !== "https://openapi.vercel.sh/vercel.json") {
  problems.push("vercel.json must use the current Vercel schema URL");
}
if (config.buildCommand !== "npm run vercel-build") {
  problems.push("Vercel buildCommand must call npm run vercel-build");
}
if (!packageJson.scripts?.["vercel-build"]?.includes("verify-vercel-env.mjs")) {
  problems.push("Vercel build must validate the production runtime environment");
}
if (config.outputDirectory !== "apps/web/dist") {
  problems.push("Vercel outputDirectory must be apps/web/dist");
}
const rewrites = Array.isArray(config.rewrites) ? config.rewrites : [];
const redirects = Array.isArray(config.redirects) ? config.redirects : [];
const legacyPlantImages = {
  "/media/plants/house-plant.jpg": "/media/plants/schefflera-640.webp",
  "/media/plants/fiddle-leaf-fig.jpg": "/media/plants/schefflera-640.webp",
  "/media/plants/snake-plant.jpg": "/media/plants/sansevieria-snake-plant-big-size-640.webp",
  "/media/plants/monstera-deliciosa.jpg": "/media/plants/monstera-deliciosa-big-size-120-cm-640.webp",
  "/media/plants/aloe-vera.jpg": "/media/plants/aloe-vera-640.webp",
  "/media/plants/peace-lily.jpg": "/media/plants/peace-lily-big-size-640.webp",
};
for (const [source, destination] of Object.entries(legacyPlantImages)) {
  const rewriteIndex = rewrites.findIndex(
    (route) => route.source === source && route.destination === destination,
  );
  if (rewriteIndex < 0) {
    problems.push(`Missing legacy plant image rewrite: ${source}`);
    continue;
  }
  if (rewriteIndex > rewrites.findIndex((route) => route.destination === "/index.html")) {
    problems.push(`Legacy plant image rewrite must precede the SPA fallback: ${source}`);
  }
  try {
    await access(new URL(`../apps/web/public${destination}`, import.meta.url));
  } catch {
    problems.push(`Legacy plant image target does not exist: ${destination}`);
  }
}
const wwwRedirect = redirects.find((route) =>
  route.source === "/:path*"
  && route.destination === "https://qleaves.qa/:path*"
  && route.permanent === true
  && route.has?.some((condition) => condition.type === "host" && condition.value === "www.qleaves.qa"),
);
if (!wwwRedirect) {
  problems.push("www.qleaves.qa must permanently redirect to the canonical https://qleaves.qa host");
}
const apiRewrite = rewrites.findIndex((route) => route.source === "/api/v1/:path*" && route.destination === "/api/index");
const sitemapRewrite = rewrites.findIndex((route) => route.source === "/sitemap.xml" && route.destination === "/api/index");
const spaRewrite = rewrites.findIndex((route) => route.destination === "/index.html");
if (apiRewrite < 0) problems.push("Missing /api/v1/* rewrite to the Express function");
if (sitemapRewrite < 0) problems.push("Missing /sitemap.xml rewrite to the Express function");
if (spaRewrite < 0) problems.push("Missing SPA fallback to index.html");
const spaSource = spaRewrite >= 0 ? String(rewrites[spaRewrite].source) : "";
const excludesApi = spaSource.includes("?!api/");
const excludesAssets = spaSource.includes("?!assets/") || spaSource.includes("?!api/|assets/");
if (spaRewrite >= 0 && (!excludesApi || !excludesAssets)) {
  problems.push("SPA fallback must explicitly exclude /api and /assets requests");
}
if (apiRewrite >= 0 && spaRewrite >= 0 && apiRewrite > spaRewrite) {
  problems.push("API rewrite must be evaluated before the SPA fallback");
}
if (sitemapRewrite >= 0 && spaRewrite >= 0 && sitemapRewrite > spaRewrite) {
  problems.push("Sitemap rewrite must be evaluated before the SPA fallback");
}

try {
  await access(new URL("../apps/web/public/sitemap.xml", import.meta.url));
  problems.push("Static sitemap.xml must not shadow the dynamic sitemap route");
} catch {
  // Absence is required: the Express route owns /sitemap.xml.
}
const fn = config.functions?.["api/index.ts"];
if (String(fn?.includeFiles ?? "").includes("generated/")) problems.push("Unexpected generated database client inclusion");
if (!String(fn?.includeFiles ?? "").includes("apps/api/src/lib/geo/*.json")) problems.push("Missing geographic JSON assets");
if (!fn || typeof fn.maxDuration !== "number" || !fn.includeFiles) {
  problems.push("api/index.ts must declare maxDuration and includeFiles for the HTML shell and geography assets");
}

for (const source of ["/ar", "/shop", "/plants/:slug", "/green-spaces/:slug"]) {
  const index = rewrites.findIndex(route => route.source === source && route.destination === "/api/index");
  if (index < 0 || index >= spaRewrite) problems.push(`Missing public metadata rewrite before SPA fallback: ${source}`);
}
if (!String(fn?.includeFiles ?? "").includes("apps/web/dist/index.html")) problems.push("Public page metadata function needs the built HTML shell");

const globalHeaders = (Array.isArray(config.headers) ? config.headers : [])
  .find((entry) => entry.source === "/(.*)")?.headers ?? [];
const reportOnlyCsp = globalHeaders.find(
  (header) => header.key === "Content-Security-Policy-Report-Only",
)?.value;
if (!reportOnlyCsp) {
  problems.push("Missing Content-Security-Policy-Report-Only header");
} else {
  for (const directive of [
    "default-src 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "report-uri /api/v1/security/csp-report",
  ]) {
    if (!reportOnlyCsp.includes(directive)) {
      problems.push(`Report-only CSP must include: ${directive}`);
    }
  }
}

if (problems.length) {
  console.error(problems.map((problem) => `- ${problem}`).join("\n"));
  process.exit(1);
}

console.log("Vercel configuration smoke check passed");
