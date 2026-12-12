/** Fractions of the original catalogue image. Null preserves uncropped rendering. */
export type CatalogueCrop = { x: number; y: number; width: number; height: number };
export function isCatalogueCrop(value: unknown): value is CatalogueCrop {
  if (!value || typeof value !== "object") return false;
  const c = value as CatalogueCrop;
  return [c.x, c.y, c.width, c.height].every(Number.isFinite)
    && c.x >= 0 && c.y >= 0 && c.width > 0 && c.height > 0 && Math.max(c.width, c.height) >= .1 - .000001
    && c.x + c.width <= 1.000001 && c.y + c.height <= 1.000001;
}
export function readCatalogueCrop(value?: string | null): CatalogueCrop | null {
  try { const crop: unknown = JSON.parse(value ?? "null"); return isCatalogueCrop(crop) ? crop : null; }
  catch { return null; }
}
/** Clamp a square in source pixels; zoom is limited to 10x the largest inscribed square. */
export function squareCrop(width: number, height: number, cx = width / 2, cy = height / 2, side = Math.min(width, height)): CatalogueCrop {
  const short = Math.min(width, height);
  const size = Math.max(short / 10, Math.min(short, side));
  return { x: Math.max(0, Math.min(width - size, cx - size / 2)) / width,
    y: Math.max(0, Math.min(height - size, cy - size / 2)) / height, width: size / width, height: size / height };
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
  return Math.abs(w - h) <= 1 && Math.min(w, h) >= Math.min(width, height) / 10 - .01;
}
export function fitCropToImage(crop: CatalogueCrop, width: number, height: number): CatalogueCrop {
  return squareCrop(width, height, (crop.x + crop.width / 2) * width, (crop.y + crop.height / 2) * height,
    Math.min(crop.width * width, crop.height * height));
}
