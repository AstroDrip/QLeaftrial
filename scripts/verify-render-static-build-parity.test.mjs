import assert from "node:assert/strict";
import { test } from "node:test";
import { assertStaticShellParity, collectAssetReferences, extractHomeBootstrap } from "./verify-render-static-build-parity.mjs";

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

function expectThrows(callback) { assert.throws(callback); }
