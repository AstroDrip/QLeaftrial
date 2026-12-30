import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import { prepareRenderStaticHomepage } from "./prepare-render-static-homepage.mjs";

const trackedShell = await readFile(new URL("../apps/web/index.html", import.meta.url), "utf8");

test("the tracked shared SPA shell stays canonical-free", () => {
  assert.doesNotMatch(trackedShell, /<link\b[^>]*\brel=["']canonical["']/i);
  assert.match(trackedShell, /application\/ld\+json/i);
});

test("adds Render homepage canonical, language alternates and Open Graph URL to built output", () => {
  const output = prepareRenderStaticHomepage(trackedShell);
  assert.match(output, /<link rel="canonical" href="https:\/\/qleaves\.qa\/" data-qleaves-seo="true"\s*\/>/);
  assert.match(output, /hreflang="en-QA" href="https:\/\/qleaves\.qa\/"/);
  assert.match(output, /hreflang="ar-QA" href="https:\/\/qleaves\.qa\/ar"/);
  assert.match(output, /hreflang="x-default" href="https:\/\/qleaves\.qa\/"/);
  assert.match(output, /property="og:url" content="https:\/\/qleaves\.qa\/"/);
  assert.match(output, /property="og:locale" content="en_QA"/);
  assert.match(output, /<title>Indoor &amp; Outdoor Plants in Qatar \| QLeaves<\/title>/);
  assert.match(output, /application\/ld\+json/i);
});

test("is idempotent and replaces stale generated homepage tags", () => {
  const first = prepareRenderStaticHomepage(trackedShell);
  const second = prepareRenderStaticHomepage(first);
  assert.equal(second, first);
  assert.equal((second.match(/\brel="canonical"/g) ?? []).length, 1);
  assert.equal((second.match(/\bhreflang=/g) ?? []).length, 3);
  assert.equal((second.match(/\bproperty="og:url"/g) ?? []).length, 1);
});

test("refuses an incomplete HTML shell", () => {
  assert.throws(() => prepareRenderStaticHomepage("<html><head><title>Broken</title>"), /complete head element/);
  assert.throws(() => prepareRenderStaticHomepage("<html><head></head></html>"), /title or shared identity schema/);
});
