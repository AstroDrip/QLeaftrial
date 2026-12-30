import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { assertCatalogueBootstrapParity, assertCatalogueShape, verifyBuildArtifacts } from "./verify-render-build-artifacts.mjs";

const version = "2026-12-21T12:00:00.000Z";
const generatedAt = "2026-12-21T12:01:00.000Z";
const products = [
  { id: "p1", slug: "plant-one", name: "Plant One", nameAr: null, category: "indoor-plants", categoryAr: null, light: null, lightAr: null, priceQar: 0, featured: false, description: "", descriptionAr: null, careLevel: null, heightCm: null, createdAt: generatedAt, media: [], image: null },
  { id: "p2", slug: "plant-two", name: "Plant Two", nameAr: null, category: "tabletop-plants", categoryAr: null, light: "Bright", lightAr: null, priceQar: 120, featured: true, description: "A plant.", descriptionAr: null, careLevel: "Easy", heightCm: 50, createdAt: generatedAt, media: [{ url: "/media/p2.webp", altText: "Plant Two", width: 640, height: 640, purpose: null, photoKey: null, catalogueCrop: null, sortOrder: 0 }], image: { url: "/media/p2.webp", altText: "Plant Two", width: 640, height: 640, purpose: null, photoKey: null, catalogueCrop: null, sortOrder: 0 } },
];
const catalogue = { version, generatedAt, productCount: 2, categoryOrder: ["indoor-plants", "tabletop-plants"], products };
const bootstrap = {
  version, generatedAt, productCount: 2, categoryOrder: ["indoor-plants", "tabletop-plants"],
  categoryCounts: { "indoor-plants": 1, "tabletop-plants": 1 },
  categoryLabelsAr: {},
  products: [{ id: "p2", slug: "plant-two", name: "Plant Two", nameAr: null, category: "tabletop-plants", categoryAr: null, light: "Bright", lightAr: null, priceQar: 120, featured: true, careLevel: "Easy", heightCm: 50, createdAt: generatedAt, image: products[1].image }],
};

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "qleaves-render-artifacts-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "apps/web/public/catalogue"), { recursive: true });
  await mkdir(join(root, "apps/web/dist/catalogue"), { recursive: true });
  const html = `<!doctype html><html><head><script type="application/json" id="qleaves-home-bootstrap">${JSON.stringify(bootstrap)}</script></head><body></body></html>`;
  await writeFile(join(root, "apps/web/public/catalogue/catalogue.json"), JSON.stringify(catalogue));
  await writeFile(join(root, "apps/web/public/catalogue/home-bootstrap.json"), JSON.stringify(bootstrap));
  await writeFile(join(root, "apps/web/dist/catalogue/catalogue.json"), JSON.stringify(catalogue));
  await writeFile(join(root, "apps/web/dist/catalogue/home-bootstrap.json"), JSON.stringify(bootstrap));
  await writeFile(join(root, "apps/web/dist/index.html"), html);
  return root;
}

test("accepts a complete catalogue and its deliberately smaller homepage selection", () => {
  assert.deepEqual(assertCatalogueBootstrapParity(catalogue, bootstrap), { version, productCount: 2, homepageProductCount: 1 });
});

test("allows zero-price published products without treating them as inventory state", () => {
  assert.equal(assertCatalogueShape(catalogue).products[0].priceQar, 0);
});

test("rejects missing or inconsistent full catalogue counts", () => {
  assert.throws(() => assertCatalogueShape({ ...catalogue, productCount: 1 }), /productCount does not match/);
  assert.throws(() => assertCatalogueShape({ ...catalogue, products: [] }), /productCount does not match/);
});

test("rejects duplicate identifiers, duplicate slugs and malformed media", () => {
  assert.throws(() => assertCatalogueShape({ ...catalogue, products: [products[0], { ...products[1], id: "p1" }] }), /duplicate product IDs/);
  assert.throws(() => assertCatalogueShape({ ...catalogue, products: [products[0], { ...products[1], slug: "plant-one" }] }), /duplicate product slugs/);
  assert.throws(() => assertCatalogueShape({ ...catalogue, products: [{ ...products[0], media: [{ url: "", altText: "" }] }, products[1]] }), /invalid product-media/);
});

test("requires the public image to match the first ordered media item", () => {
  assert.throws(() => assertCatalogueShape({ ...catalogue, products: [{ ...products[1], image: null }, products[0]] }), /image must equal the first ordered media item/);
  assert.throws(() => assertCatalogueShape({ ...catalogue, products: [{ ...products[0], image: products[1].image }, products[1]] }), /image must be null when its media list is empty/);
});

test("rejects version, generatedAt, count and selected-product metadata drift", () => {
  assert.throws(() => assertCatalogueBootstrapParity(catalogue, { ...bootstrap, version: "2026-12-20T00:00:00.000Z" }), /version does not match/);
  assert.throws(() => assertCatalogueBootstrapParity(catalogue, { ...bootstrap, generatedAt: "2026-12-20T00:00:00.000Z" }), /generatedAt does not match/);
  assert.throws(() => assertCatalogueBootstrapParity(catalogue, { ...bootstrap, productCount: 1 }), /productCount does not match/);
  assert.throws(() => assertCatalogueBootstrapParity(catalogue, { ...bootstrap, categoryOrder: ["changed"] }), /categoryOrder does not match/);
  assert.throws(() => assertCatalogueBootstrapParity(catalogue, { ...bootstrap, products: [{ ...bootstrap.products[0], priceQar: 121 }] }), /different priceQar/);
  assert.throws(() => assertCatalogueBootstrapParity(catalogue, { ...bootstrap, products: [{ ...bootstrap.products[0], image: null }] }), /different image/);
});

test("rejects a homepage product that is absent from the full catalogue", () => {
  assert.throws(() => assertCatalogueBootstrapParity(catalogue, { ...bootstrap, products: [{ id: "missing", slug: "missing", name: "Missing", category: "indoor", priceQar: 1 }] }), /absent from the full static catalogue/);
});

test("rejects invalid timestamps and homepage payloads larger than their full catalogue", () => {
  assert.throws(() => assertCatalogueShape({ ...catalogue, version: "not-a-date" }), /valid timestamp/);
  assert.throws(() => assertCatalogueBootstrapParity(catalogue, { ...bootstrap, products: [bootstrap.products[0], bootstrap.products[0], bootstrap.products[0]] }), /between one and productCount/);
});

test("verifies every generated file and the HTML-embedded bootstrap against each other", async t => {
  const root = await fixture(t);
  assert.deepEqual(await verifyBuildArtifacts(root), { version, productCount: 2, homepageProductCount: 1 });
});

test("fails when the Vite public-copy output is absent or differs from its source", async t => {
  const root = await fixture(t);
  await rm(join(root, "apps/web/dist/catalogue/catalogue.json"));
  await assert.rejects(() => verifyBuildArtifacts(root), /Published static catalogue is missing/);
  await writeFile(join(root, "apps/web/dist/catalogue/catalogue.json"), JSON.stringify({ ...catalogue, version: "2026-12-20T00:00:00.000Z" }));
  await assert.rejects(() => verifyBuildArtifacts(root), /differs from the generated public catalogue/);
});

test("fails when the embedded bootstrap is malformed or stale", async t => {
  const root = await fixture(t);
  const htmlPath = join(root, "apps/web/dist/index.html");
  await writeFile(htmlPath, "<html><head></head></html>");
  await assert.rejects(() => verifyBuildArtifacts(root), /missing qleaves-home-bootstrap/);
  await writeFile(htmlPath, `<script type="application/json" id="qleaves-home-bootstrap">${JSON.stringify({ ...bootstrap, version: "2026-12-20T00:00:00.000Z" })}</script>`);
  await assert.rejects(() => verifyBuildArtifacts(root), /differs from the generated public bootstrap/);
});
