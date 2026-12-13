import { describe, expect, it } from "vitest";
import { catalogueCropStyle, isCatalogueCrop, readCatalogueCrop, squareCrop, cropFitsImage, fitCropToImage } from "../src/lib/photo-framing.js";

describe("catalogue framing geometry", () => {
  it("keeps old and reset photos uncropped", () => {
    expect(readCatalogueCrop(null)).toBeNull();
    expect(readCatalogueCrop(undefined)).toBeNull();
    expect(readCatalogueCrop("invalid")).toBeNull();
  });
  it("computes a square from portrait and landscape source dimensions", () => {
    expect(squareCrop(600, 1200)).toEqual({ x: 0, y: .25, width: 1, height: .5 });
    expect(squareCrop(1200, 600)).toEqual({ x: .25, y: 0, width: .5, height: 1 });
  });
  it("clamps movement to the image edges and zoom to ten times", () => {
    const crop = squareCrop(600, 1200, -100, 1500, 1);
    expect(crop).toEqual({ x: 0, y: .95, width: .1, height: .05 });
    expect(crop.width * 600).toBe(crop.height * 1200);
  });
  it("maps the selected source square exactly to the catalogue viewport", () => {
    const crop = squareCrop(600, 1200, 300, 600, 300);
    expect(crop).toEqual({ x: .25, y: .375, width: .5, height: .25 });
    expect(catalogueCropStyle(crop)).toMatchObject({ width: "200%", height: "400%", left: "-50%", top: "-150%" });
  });
  it("rejects invalid, outside-image and excessive-zoom data", () => {
    for (const crop of [null, {}, { x: 0, y: 0, width: 0, height: 1 }, { x: 1, y: 0, width: .2, height: .2 },
      { x: NaN, y: 0, width: 1, height: 1 }, { x: 0, y: 0, width: .01, height: .01 }]) expect(isCatalogueCrop(crop)).toBe(false);
  });
});

it("preserves the entire portrait with side margins and landscape with top/bottom margins", () => {
  const portrait = squareCrop(600, 1200, 300, 600, 1200);
  expect(portrait).toEqual({ x: -.5, y: 0, width: 2, height: 1 });
  expect(cropFitsImage(portrait, 600, 1200)).toBe(true);
  expect(catalogueCropStyle(portrait)).toMatchObject({ width: "50%", height: "100%", left: "25%", top: "0%" });
  expect(fitCropToImage(portrait, 300, 600)).toEqual(portrait);
  const landscape = squareCrop(1200, 600, 600, 300, 1200);
  expect(landscape).toEqual({ x: 0, y: -.5, width: 1, height: 2 });
  expect(cropFitsImage(landscape, 1200, 600)).toBe(true);
  expect(readCatalogueCrop(JSON.stringify(portrait))).toEqual(portrait);
  expect(cropFitsImage({ x: -2, y: 0, width: 3, height: 1.5 }, 600, 1200)).toBe(false);
});
