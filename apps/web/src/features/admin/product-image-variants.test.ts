import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createProductImageVariants, type ProductImageContentType } from "./product-image-variants";

const headers: Record<ProductImageContentType, number[]> = {
  "image/webp": [82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80],
  "image/png": [137, 80, 78, 71, 13, 10, 26, 10],
  "image/jpeg": [255, 216, 255, 224],
};
const sizes = new WeakMap<Blob, { width: number; height: number }>();
function source(type = "image/jpeg") { return new File(["source"], "plant", { type }); }

describe("browser product image variants", () => {
  const drawImage = vi.fn();
  let format: (requested: ProductImageContentType) => ProductImageContentType;
  let mismatch: boolean;
  let dimensionsWrong: boolean;
  let sourceSize: { width: number; height: number };
  const close = vi.fn();
  beforeEach(() => {
    drawImage.mockClear(); close.mockClear();
    sourceSize = { width: 2800, height: 2100 }; mismatch = false; dimensionsWrong = false;
    format = requested => requested;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, callback, type) {
      const actual = format((type ?? "image/png") as ProductImageContentType);
      const blob = new Blob([new Uint8Array(headers[actual])], { type: mismatch ? "image/gif" : actual });
      sizes.set(blob, { width: this.width + Number(dimensionsWrong), height: this.height });
      callback(blob);
    });
    vi.stubGlobal("createImageBitmap", vi.fn(async (blob: Blob) => ({ ...(sizes.get(blob) ?? sourceSize), close })));
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it("does not enlarge a small source and releases all decoded images", async () => {
    sourceSize = { width: 320, height: 240 };
    const variants = await createProductImageVariants(source("image/png"));
    expect(variants.map(item => [item.width, item.height])).toEqual([[320, 240], [320, 240]]);
    expect(variants.map(item => item.purpose)).toEqual(["catalog", "detail"]);
    expect(variants.every(item => item.contentType === "image/webp")).toBe(true);
    expect(close).toHaveBeenCalledTimes(3);
  });
  it("creates aspect-preserving 640px and 1400px WebP variants", async () => {
    const variants = await createProductImageVariants(source());
    expect(variants.map(item => [item.width, item.height])).toEqual([[640, 480], [1400, 1050]]);
    expect(drawImage).toHaveBeenNthCalledWith(1, expect.anything(), 0, 0, 640, 480);
  });
  it("uses actual JPEG metadata when WebP encoding falls back to PNG for a camera JPEG", async () => {
    format = requested => requested === "image/webp" ? "image/png" : requested;
    const variants = await createProductImageVariants(source());
    expect(variants.every(item => item.contentType === "image/jpeg" && item.blob.type === item.contentType && item.byteSize === item.blob.size)).toBe(true);
  });
  it("preserves PNG fallback for a source that may have transparency", async () => {
    format = requested => requested === "image/webp" ? "image/png" : requested;
    const variants = await createProductImageVariants(source("image/png"));
    expect(variants.every(item => item.contentType === "image/png")).toBe(true);
  });
  it("rejects encoded MIME/signature mismatch before upload", async () => {
    mismatch = true;
    await expect(createProductImageVariants(source())).rejects.toThrow(/inconsistent image format/);
    expect(close).toHaveBeenCalledTimes(1);
  });
  it("rejects mismatched encoded dimensions and frees decoded images", async () => {
    dimensionsWrong = true;
    await expect(createProductImageVariants(source())).rejects.toThrow(/dimensions do not match/);
    expect(close).toHaveBeenCalledTimes(2);
  });
  it("rejects GIF input instead of flattening animation", async () => {
    await expect(createProductImageVariants(source("image/gif"))).rejects.toThrow(/JPEG, PNG, or WebP/i);
    expect(createImageBitmap).not.toHaveBeenCalled();
  });
});
