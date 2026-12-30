import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const yaml = readFileSync(new URL("../render.yaml", import.meta.url), "utf8");
const routesStart = yaml.indexOf("    routes:");
const apiServiceStart = yaml.indexOf("  # API and server-rendered page metadata.");
assert.ok(routesStart >= 0 && apiServiceStart > routesStart, "Static Site routes must be present before the API service");
const routes = yaml.slice(routesStart, apiServiceStart);
const fallbackIndex = routes.indexOf("source: /*");
assert.ok(fallbackIndex >= 0, "expected a final wildcard fallback rule");

function escapeRegExp(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

test("Static Site fallback is last and proxies unmatched paths to the API shell", () => {
  const fallback = routes.match(/- type: rewrite\s+source: \/\*\s+destination: (\S+)/g) ?? [];
  assert.equal(fallback.length, 1, "expected one final wildcard fallback rule");
  assert.match(fallback[0], /destination: https:\/\/qleaves-staging-api\.onrender\.com\/\*$/);
  assert.doesNotMatch(fallback[0], /destination: \/index\.html/);
  assert.ok(routes.indexOf("source: /api/*") < fallbackIndex, "API rewrite must be evaluated before the catch-all");
  assert.ok(routes.indexOf("source: /plants/*") < fallbackIndex, "SEO page rewrites must be evaluated before the catch-all");
  assert.ok(routes.indexOf("source: /ar") < fallbackIndex, "Arabic homepage SEO rewrite must be evaluated before the catch-all");
  assert.ok(routes.indexOf("source: /green-spaces") < fallbackIndex, "Green Spaces landing page must be explicitly rewritten before the catch-all");
  assert.ok(routes.indexOf("source: /green-spaces/*") < fallbackIndex, "Green Spaces articles must be explicitly rewritten before the catch-all");
});

test("both Render services skip automatic dependency installation when their build commands run npm ci", () => {
  assert.equal((yaml.match(/key: SKIP_INSTALL_DEPS/g) ?? []).length, 2);
  assert.equal((yaml.match(/npm ci --include=dev/g) ?? []).length, 2);
});

test("all six legacy plant image URLs rewrite to existing WebP assets on the Static Site", () => {
  const serverSource = readFileSync(new URL("../apps/api/src/standalone-storefront.ts", import.meta.url), "utf8");
  const map = serverSource.match(/const legacyPlantFiles = \{([\s\S]*?)\};/);
  assert.ok(map, "existing standalone server must retain its legacy image mapping as the source of truth");
  const aliases = Object.fromEntries([...map[1].matchAll(/"([^"]+)":\s*"([^"]+)"/g)].map((match) => [match[1], match[2]]));
  assert.equal(Object.keys(aliases).length, 6, "expected the six historical aliases");
  for (const [legacy, actual] of Object.entries(aliases)) {
    const source = `/media/plants/${legacy}`;
    const destination = `/media/plants/${actual}`;
    const rule = new RegExp(`source: ${escapeRegExp(source)}\\s+destination: ${escapeRegExp(destination)}`);
    assert.match(routes, rule, `missing Static Site rewrite for ${legacy}`);
    assert.ok(existsSync(new URL(`../apps/web/public${destination}`, import.meta.url)), `missing public WebP target ${actual}`);
    assert.ok(routes.indexOf(`source: ${source}`) < fallbackIndex, `${legacy} alias must precede the catch-all`);
  }
});
