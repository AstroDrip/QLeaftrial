import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const expectedExternalRoutes = [
  "/api/*", "/sitemap.xml", "/ar", "/about", "/services", "/privacy", "/terms",
  "/shipping-returns", "/shop", "/green-spaces", "/green-spaces/*", "/blog", "/blog/*", "/plants/*", "/*",
];
const configuredApiOrigin = "https://qleaves-staging-api.onrender.com";
const expectedImageRoutes = new Map([
  ["/media/plants/house-plant.jpg", "/media/plants/schefflera-640.webp"],
  ["/media/plants/fiddle-leaf-fig.jpg", "/media/plants/schefflera-640.webp"],
  ["/media/plants/snake-plant.jpg", "/media/plants/sansevieria-snake-plant-big-size-640.webp"],
  ["/media/plants/monstera-deliciosa.jpg", "/media/plants/monstera-deliciosa-big-size-120-cm-640.webp"],
  ["/media/plants/aloe-vera.jpg", "/media/plants/aloe-vera-640.webp"],
  ["/media/plants/peace-lily.jpg", "/media/plants/peace-lily-big-size-640.webp"],
]);

function fail(message) { throw new Error(message); }

function parseOrigin(raw) {
  if (typeof raw !== "string" || !raw.trim()) fail("The configured Render API origin is required");
  let url;
  try { url = new URL(raw); } catch { fail("The configured Render API origin must be a valid HTTPS origin"); }
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash || url.origin !== raw) {
    fail("The Render API origin must be an exact HTTPS origin");
  }
  return url.origin;
}

function parseFirstStaticServiceRoutes(yamlText) {
  if (typeof yamlText !== "string" || !yamlText.trim()) fail("render.yaml is missing or empty");
  const lines = yamlText.replace(/^\uFEFF/, "").split(/\r?\n/);
  const servicesStart = lines.findIndex(line => /^services:\s*$/.test(line));
  if (servicesStart < 0) fail("render.yaml is missing the services section");
  const serviceStart = lines.findIndex((line, index) => index > servicesStart && /^  - type: web\s*$/.test(line));
  if (serviceStart < 0) fail("render.yaml is missing the Static Site service");
  let serviceEnd = lines.findIndex((line, index) => index > serviceStart && (/^  - type: /.test(line) || /^envVarGroups:/.test(line)));
  if (serviceEnd < 0) serviceEnd = lines.length;
  const serviceLines = lines.slice(serviceStart, serviceEnd);
  if (!serviceLines.some(line => /^    name: qleaves-staging-web\s*$/.test(line)) ||
      !serviceLines.some(line => /^    runtime: static\s*$/.test(line))) {
    fail("The first Render web service must remain qleaves-staging-web with runtime: static");
  }
  const routeStart = serviceLines.findIndex(line => /^    routes:\s*$/.test(line));
  if (routeStart < 0) fail("The Static Site service is missing its routes block");
  let routeEnd = serviceLines.findIndex((line, index) => index > routeStart && /^    [A-Za-z][A-Za-z0-9_-]*:\s*$/.test(line));
  if (routeEnd < 0) routeEnd = serviceLines.length;
  const routeLines = serviceLines.slice(routeStart + 1, routeEnd);
  const routes = [];
  let current = null;
  for (const line of routeLines) {
    if (/^      - type: rewrite\s*$/.test(line)) {
      if (current) routes.push(current);
      current = {};
      continue;
    }
    if (!current) {
      if (line.trim()) fail("Unexpected content in the Static Site rewrite block");
      continue;
    }
    const field = line.match(/^        (source|destination):\s*(.*?)\s*$/);
    if (field) {
      if (Object.hasOwn(current, field[1])) fail(`Duplicate ${field[1]} field in a Static Site rewrite`);
      current[field[1]] = field[2].replace(/^(["'])(.*)\1$/, "$2");
    } else if (line.trim() && !/^\s+#/.test(line)) {
      fail("Unsupported YAML structure in the Static Site rewrite block; review this verifier before changing Render routes");
    }
  }
  if (current) routes.push(current);
  if (!routes.length || routes.some(route => !route.source || !route.destination)) fail("Every Static Site rewrite must have exactly one source and one destination");
  return routes;
}

export function verifyStaticRouteConfig(yamlText, apiOriginValue) {
  const apiOrigin = parseOrigin(apiOriginValue);
  const routes = parseFirstStaticServiceRoutes(yamlText);
  const sourceCounts = new Map();
  for (const route of routes) sourceCounts.set(route.source, (sourceCounts.get(route.source) ?? 0) + 1);
  const duplicates = [...sourceCounts].filter(([, count]) => count !== 1).map(([source]) => source);
  if (duplicates.length) fail(`Duplicate Static Site rewrite source(s): ${duplicates.join(", ")}`);

  const externalRoutes = routes.filter(route => /^https?:\/\//i.test(route.destination));
  const externalSources = externalRoutes.map(route => route.source);
  if (JSON.stringify(externalSources) !== JSON.stringify(expectedExternalRoutes)) {
    fail("Static Site API/SEO rewrite routes are missing, duplicated, reordered or unexpected; review the expected route list in this verifier");
  }
  for (const route of externalRoutes) {
    let destination;
    try { destination = new URL(route.destination.replace(/\*$/, "placeholder")); }
    catch { fail(`Invalid external rewrite destination for ${route.source}`); }
    if (destination.protocol !== "https:" || destination.origin !== apiOrigin || destination.username || destination.password || destination.search || destination.hash) {
      fail(`Rewrite ${route.source} does not target the configured Render API origin`);
    }
    const expectedPath = route.source.replace(/\*$/, "placeholder");
    if (destination.pathname !== expectedPath) fail(`Rewrite ${route.source} changes the forwarded path`);
  }

  const imageRoutes = routes.filter(route => route.source.startsWith("/media/plants/"));
  if (imageRoutes.length !== expectedImageRoutes.size) fail("The Static Site must retain all six reviewed legacy image aliases");
  for (const route of imageRoutes) {
    if (expectedImageRoutes.get(route.source) !== route.destination) fail(`Legacy image alias ${route.source} has an unexpected target`);
  }
  const expectedRouteCount = expectedExternalRoutes.length + expectedImageRoutes.size;
  if (routes.length !== expectedRouteCount) {
    fail(`Unexpected Static Site rewrite count: expected ${expectedRouteCount}, found ${routes.length}`);
  }
  if (routes.at(-1)?.source !== "/*") fail("The API catch-all rewrite must remain the final Static Site route");
  return { apiOrigin, externalRewriteCount: externalRoutes.length, imageAliasCount: imageRoutes.length, routeCount: routes.length };
}

export async function verifyStaticRouteConfigFile({ yamlPath = "render.yaml", env = process.env } = {}) {
  let yamlText;
  try { yamlText = await readFile(yamlPath, "utf8"); }
  catch { fail("render.yaml could not be read from the repository root"); }
  return verifyStaticRouteConfig(yamlText, env.QLEAVES_RENDER_API_ORIGIN || configuredApiOrigin);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  verifyStaticRouteConfigFile().then(result => {
    console.log(`Render Static Site route config passed: ${result.externalRewriteCount} API/SEO rewrites and ${result.imageAliasCount} legacy image aliases target ${result.apiOrigin}`);
  }).catch(error => {
    console.error(error instanceof Error ? error.message : "Render Static Site route config verification failed");
    process.exitCode = 1;
  });
}
