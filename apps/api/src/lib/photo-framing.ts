/** Square viewport fractions of the original image; negative offsets represent white margins. Null preserves uncropped rendering. */
export type CatalogueCrop = { x: number; y: number; width: number; height: number };
export function isCatalogueCrop(value: unknown): value is CatalogueCrop {
  if (!value || typeof value !== "object") return false;
  const c = value as CatalogueCrop;
  if (![c.x, c.y, c.width, c.height].every(Number.isFinite) || c.width <= 0 || c.height <= 0) return false;
  // A square viewport encodes the source aspect ratio as height/width.
  const frameWidth = Math.max(1, c.width / c.height), frameHeight = Math.max(1, c.height / c.width);
  return c.width <= 16384 && c.height <= 16384 && Math.max(c.width, c.height) >= .1 - .000001
    && c.width <= frameWidth + .000001 && c.height <= frameHeight + .000001
    && c.x >= (1 - frameWidth) / 2 - .000001 && c.y >= (1 - frameHeight) / 2 - .000001
    && c.x + c.width <= (1 + frameWidth) / 2 + .000001 && c.y + c.height <= (1 + frameHeight) / 2 + .000001
    && c.x < 1 && c.y < 1 && c.x + c.width > 0 && c.y + c.height > 0;
}
export function readCatalogueCrop(value?: string | null): CatalogueCrop | null {
  try { const crop: unknown = JSON.parse(value ?? "null"); return isCatalogueCrop(crop) ? crop : null; }
  catch { return null; }
}
/** Clamp a square in source pixels, from full-photo fit to 10x the inscribed square. */
export function squareCrop(width: number, height: number, cx = width / 2, cy = height / 2, side = Math.min(width, height)): CatalogueCrop {
  const short = Math.min(width, height);
  const size = Math.max(short / 10, Math.min(Math.max(width, height), side));
  return { x: Math.max(Math.min(0, width - size), Math.min(Math.max(0, width - size), cx - size / 2)) / width,
    y: Math.max(Math.min(0, height - size), Math.min(Math.max(0, height - size), cy - size / 2)) / height, width: size / width, height: size / height };
}
/** Full image dimensions and translation relative to a square crop viewport. */
export function catalogueCropStyle(crop: CatalogueCrop) {
  return { position: "absolute" as const, maxWidth: "none", maxHeight: "none",
    width: `${100 / crop.width}%`, height: `${100 / crop.height}%`,
    left: `${-100 * crop.x / crop.width}%`, top: `${-100 * crop.y / crop.height}%`,
    objectFit: "fill" as const, objectPosition: "center", transform: "none" };
}

/** Same square constraint as the saved-photo editor; normalized values survive image resizing. */
export function cropFitsImage(crop: CatalogueCrop, width: number, height: number): boolean {
  const w = crop.width * width, h = crop.height * height;
  const side = Math.max(width, height), epsilon = 1;
  return isCatalogueCrop(crop) && Math.abs(w - h) <= epsilon
    && Math.min(w, h) >= Math.min(width, height) / 10 - .01 && Math.max(w, h) <= side + epsilon;
}
export function fitCropToImage(crop: CatalogueCrop, width: number, height: number): CatalogueCrop {
  if (cropFitsImage(crop, width, height)) return crop;
  return squareCrop(width, height, (crop.x + crop.width / 2) * width, (crop.y + crop.height / 2) * height,
    Math.min(crop.width * width, crop.height * height));
}
