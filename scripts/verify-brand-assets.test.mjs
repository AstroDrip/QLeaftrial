import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const read = path => readFileSync(new URL("../" + path, import.meta.url));
const brand = "apps/web/public/brand/";
const logo = "qleaves-logo-life-in-every-leaf.png";
const share = "qleaves-share-life-in-every-leaf.png";

function pngSize(bytes) {
  assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

test("preserves the supplied complete artwork and social canvas dimensions", () => {
  const artwork = read(brand + logo);
  assert.deepEqual(pngSize(artwork), [1344, 756]);
  assert.equal(createHash("sha256").update(artwork).digest("hex"),
    "8e14b208d904ab4524fe800e8d33973d7d72945bf02e2cb2782da4189c14d733");
  assert.deepEqual(pngSize(read(brand + share)), [1200, 630]);
});

test("full logo placements and metadata use raster artwork without SVG overlays", () => {
  const placements = [
    "apps/web/src/components/SiteHeader.tsx", "apps/web/src/components/Footer.tsx",
    "apps/web/src/features/admin/AdminLayout.tsx", "apps/web/src/features/admin/AdminInvoicePage.tsx",
    "apps/api/src/lib/seo-structured-data.ts", "apps/web/index.html"
  ];
  const social = [
    "apps/web/index.html", "apps/web/src/components/Seo.tsx", "apps/api/src/modules/seo/page-metadata.ts"
  ];
  for (const path of placements) assert.ok(read(path).toString().includes(logo), path);
  for (const path of social) assert.ok(read(path).toString().includes(share), path);
  for (const path of new Set([...placements, ...social])) {
    assert.doesNotMatch(read(path).toString(), /\/brand\/qleaves-(?:logo|share)[\w-]*\.svg/, path);
  }
});
