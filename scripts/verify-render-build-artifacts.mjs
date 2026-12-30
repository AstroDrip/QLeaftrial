import { isDeepStrictEqual } from "node:util";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

function fail(message) {
  throw new Error(message);
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function assertTimestamp(value, label) {
  if (typeof value !== "string" || !value.trim() || Number.isNaN(Date.parse(value))) {
    fail(`${label} must be a valid timestamp`);
  }
}

function assertMedia(value, label) {
  if (!isObject(value) || typeof value.url !== "string" || !value.url.trim() || typeof value.altText !== "string") {
    fail(`${label} contains an invalid product-media record`);
  }
  for (const field of ["width", "height"]) {
    if (value[field] !== null && value[field] !== undefined && (!Number.isSafeInteger(value[field]) || value[field] < 1)) {
      fail(`${label} contains an invalid media ${field}`);
    }
  }
  for (const field of ["purpose", "photoKey", "catalogueCrop"]) {
    if (value[field] !== null && value[field] !== undefined && typeof value[field] !== "string") {
      fail(`${label} contains an invalid media ${field}`);
    }
  }
  if (value.sortOrder !== undefined && (!Number.isSafeInteger(value.sortOrder) || value.sortOrder < 0)) {
    fail(`${label} contains an invalid media sortOrder`);
  }
}

function assertBootstrapShape(value, label = "Homepage bootstrap") {
  if (!isObject(value)) fail(`${label} must be a JSON object`);
  assertTimestamp(value.version, `${label} version`);
  assertTimestamp(value.generatedAt, `${label} generatedAt`);
  if (!Number.isSafeInteger(value.productCount) || value.productCount < 1) {
    fail(`${label} productCount must be a positive safe integer`);
  }
  if (!Array.isArray(value.products) || value.products.length < 1 || value.products.length > value.productCount) {
    fail(`${label} products must contain between one and productCount products`);
  }
  if (!isObject(value.categoryCounts) || !isObject(value.categoryLabelsAr)) {
    fail(`${label} is missing category count or Arabic label maps`);
  }
  for (const [category, count] of Object.entries(value.categoryCounts)) {
    if (!category || !Number.isSafeInteger(count) || count < 0) {
      fail(`${label} contains an invalid category count`);
    }
  }
  for (const [category, labelValue] of Object.entries(value.categoryLabelsAr)) {
    if (!category || typeof labelValue !== "string") {
      fail(`${label} contains an invalid Arabic category label`);
    }
  }
  const ids = new Set();
  const slugs = new Set();
  for (const product of value.products) {
    if (!isObject(product) || typeof product.id !== "string" || !product.id.trim() ||
        typeof product.slug !== "string" || !product.slug.trim() ||
        typeof product.name !== "string" || !product.name.trim() ||
        typeof product.category !== "string" || !product.category.trim() ||
        typeof product.priceQar !== "number" || !Number.isFinite(product.priceQar) || product.priceQar < 0) {
      fail(`${label} contains an invalid homepage product`);
    }
    if (ids.has(product.id) || slugs.has(product.slug)) fail(`${label} contains duplicate homepage product identifiers`);
    ids.add(product.id);
    slugs.add(product.slug);
  }
  return value;
}

export function assertCatalogueShape(value, label = "Public catalogue") {
  if (!isObject(value)) fail(`${label} must be a JSON object`);
  assertTimestamp(value.version, `${label} version`);
  assertTimestamp(value.generatedAt, `${label} generatedAt`);
  if (!Number.isSafeInteger(value.productCount) || value.productCount < 1) {
    fail(`${label} productCount must be a positive safe integer`);
  }
  if (!Array.isArray(value.products) || value.products.length !== value.productCount) {
    fail(`${label} productCount does not match its complete products array`);
  }
  if (value.categoryOrder !== undefined && (!Array.isArray(value.categoryOrder) ||
      value.categoryOrder.some(item => typeof item !== "string" || !item.trim()) ||
      new Set(value.categoryOrder).size !== value.categoryOrder.length)) {
    fail(`${label} categoryOrder must be an array of unique non-empty strings when present`);
  }

  const ids = new Set();
  const slugs = new Set();
  for (const product of value.products) {
    if (!isObject(product) || typeof product.id !== "string" || !product.id.trim() ||
        typeof product.slug !== "string" || !product.slug.trim() ||
        typeof product.name !== "string" || !product.name.trim() ||
        typeof product.category !== "string" || !product.category.trim() ||
        typeof product.priceQar !== "number" || !Number.isFinite(product.priceQar) || product.priceQar < 0 ||
        typeof product.featured !== "boolean" || typeof product.description !== "string" ||
        !Array.isArray(product.media)) {
      fail(`${label} contains an invalid public product`);
    }
    if (ids.has(product.id)) fail(`${label} contains duplicate product IDs`);
    if (slugs.has(product.slug)) fail(`${label} contains duplicate product slugs`);
    ids.add(product.id);
    slugs.add(product.slug);
    for (const medium of product.media) assertMedia(medium, label);
    if (product.image !== null) assertMedia(product.image, label);
    if (product.media.length > 0 && !isDeepStrictEqual(product.image, product.media[0])) {
      fail(`${label} product ${product.id} image must equal the first ordered media item`);
    }
    if (product.media.length === 0 && product.image !== null) {
      fail(`${label} product ${product.id} image must be null when its media list is empty`);
    }
  }
  return value;
}

export function assertCatalogueBootstrapParity(catalogueValue, bootstrapValue) {
  const catalogue = assertCatalogueShape(catalogueValue);
  const bootstrap = assertBootstrapShape(bootstrapValue);
  if (catalogue.version !== bootstrap.version) {
    fail("Static catalogue version does not match the homepage bootstrap version");
  }
  if (catalogue.generatedAt !== bootstrap.generatedAt) {
    fail("Static catalogue generatedAt does not match the homepage bootstrap generatedAt");
  }
  if (catalogue.productCount !== bootstrap.productCount) {
    fail("Static catalogue productCount does not match the homepage bootstrap productCount");
  }
  if (!isDeepStrictEqual(catalogue.categoryOrder, bootstrap.categoryOrder)) {
    fail("Static catalogue categoryOrder does not match the homepage bootstrap categoryOrder");
  }
  const catalogueById = new Map(catalogue.products.map(product => [product.id, product]));
  for (const product of bootstrap.products) {
    const fullProduct = catalogueById.get(product.id);
    if (!fullProduct) fail(`Homepage bootstrap product ${product.id} is absent from the full static catalogue`);
    for (const field of ["slug", "name", "nameAr", "category", "categoryAr", "categoryParent", "categoryPriority", "categorySortOrder", "light", "lightAr", "priceQar", "featured", "careLevel", "heightCm", "createdAt", "image"]) {
      if (product[field] !== undefined && !isDeepStrictEqual(product[field], fullProduct[field])) {
        fail(`Homepage bootstrap product ${product.id} has a different ${field} from the full static catalogue`);
      }
    }
  }
  return { version: catalogue.version, productCount: catalogue.productCount, homepageProductCount: bootstrap.products.length };
}

function parseEmbeddedBootstrap(html) {
  if (typeof html !== "string") fail("Built HTML shell is not text");
  const match = html.match(/<script\b(?=[^>]*\bid=["']qleaves-home-bootstrap["'])(?=[^>]*\btype=["']application\/json["'])[^>]*>([\s\S]*?)<\/script>/i);
  if (!match) fail("Built HTML shell is missing qleaves-home-bootstrap");
  try {
    return JSON.parse(match[1]);
  } catch {
    fail("Built HTML shell contains invalid qleaves-home-bootstrap JSON");
  }
}

async function readJson(path, label) {
  let text;
  try {
    text = await readFile(path, "utf8");
  } catch {
    fail(`${label} is missing or unreadable: ${path}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    fail(`${label} contains invalid JSON: ${path}`);
  }
}

export async function verifyBuildArtifacts(root = process.cwd()) {
  const publicDir = resolve(root, "apps/web/public/catalogue");
  const distDir = resolve(root, "apps/web/dist");
  const publicCatalogue = await readJson(resolve(publicDir, "catalogue.json"), "Generated public catalogue");
  const publicBootstrap = await readJson(resolve(publicDir, "home-bootstrap.json"), "Generated homepage bootstrap");
  const distCatalogue = await readJson(resolve(distDir, "catalogue/catalogue.json"), "Published static catalogue");
  const distBootstrap = await readJson(resolve(distDir, "catalogue/home-bootstrap.json"), "Published homepage bootstrap");
  let html;
  try {
    html = await readFile(resolve(distDir, "index.html"), "utf8");
  } catch {
    fail("Built apps/web/dist/index.html is missing or unreadable");
  }

  const result = assertCatalogueBootstrapParity(publicCatalogue, publicBootstrap);
  assertCatalogueShape(distCatalogue, "Published static catalogue");
  assertBootstrapShape(distBootstrap, "Published homepage bootstrap");
  if (!isDeepStrictEqual(distCatalogue, publicCatalogue)) {
    fail("Vite's published catalogue file differs from the generated public catalogue");
  }
  if (!isDeepStrictEqual(distBootstrap, publicBootstrap)) {
    fail("Vite's published homepage bootstrap differs from the generated public bootstrap");
  }
  const embedded = assertBootstrapShape(parseEmbeddedBootstrap(html), "Embedded homepage bootstrap");
  if (!isDeepStrictEqual(embedded, publicBootstrap)) {
    fail("Built HTML homepage bootstrap differs from the generated public bootstrap");
  }
  assertCatalogueBootstrapParity(distCatalogue, embedded);
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  verifyBuildArtifacts().then(result => {
    console.log(`Render build artefacts passed: ${result.productCount} full-catalogue products, ${result.homepageProductCount} homepage products, version ${result.version}`);
  }).catch(error => {
    console.error(error instanceof Error ? error.message : "Render build artefact verification failed");
    process.exitCode = 1;
  });
}
