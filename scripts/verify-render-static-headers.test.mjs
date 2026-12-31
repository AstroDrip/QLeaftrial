import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const renderYaml = readFileSync(new URL("../render.yaml", import.meta.url), "utf8");
const standaloneSource = readFileSync(new URL("../apps/api/src/standalone-storefront.ts", import.meta.url), "utf8");
const staticSiteSection = renderYaml.split("  # API and server-rendered page metadata.")[0];

function escapeRegExp(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
function configuredHeader(name, path = "/*") {
  const match = staticSiteSection.match(new RegExp(`^\\s*- path: ${escapeRegExp(path)}\\r?\\n\\s+name: ${escapeRegExp(name)}\\r?\\n\\s+value: ([^\\r\\n]+)$`, "m"));
  const value = match?.[1];
  return value?.startsWith('"') && value.endsWith('"') ? value.slice(1, -1) : value;
}

test("Static Site repeats the existing API Content-Security-Policy-Report-Only policy exactly", () => {
  const source = standaloneSource.match(/"Content-Security-Policy-Report-Only": "([^"\n]+)"/);
  assert.ok(source, "existing API report-only policy must remain present");
  assert.equal(configuredHeader("Content-Security-Policy-Report-Only"), source[1]);
  assert.match(configuredHeader("Content-Security-Policy-Report-Only") ?? "", /report-uri \/api\/v1\/security\/csp-report$/);
});

test("Static Site HSTS matches the existing one-year API policy without broader scope", () => {
  const source = standaloneSource.match(/setHeader\("Strict-Transport-Security", "([^"\n]+)"\)/);
  assert.ok(source, "existing API HSTS policy must remain present");
  const configured = configuredHeader("Strict-Transport-Security");
  assert.equal(configured, source[1]);
  assert.doesNotMatch(configured ?? "", /includeSubDomains|preload/i);
});

test("Static Site preserves the previous cache policy for media and map files and revalidates the homepage", () => {
  assert.equal(configuredHeader("Cache-Control", "/"), "no-cache");
  assert.equal(configuredHeader("Cache-Control", "/media/*"), "public, max-age=86400");
  assert.equal(configuredHeader("Cache-Control", "/maps/*"), "public, max-age=86400");
});

test("Security headers are global Static Site response headers, not added as CSP enforcement", () => {
  assert.equal((staticSiteSection.match(/name: Content-Security-Policy-Report-Only/g) ?? []).length, 1);
  assert.equal((staticSiteSection.match(/name: Strict-Transport-Security/g) ?? []).length, 1);
  assert.doesNotMatch(staticSiteSection, /name: Content-Security-Policy\r?\n/);
});

test("the staging Static Site is explicitly excluded from indexing", () => {
  assert.equal(configuredHeader("X-Robots-Tag"), "noindex, nofollow");
});
