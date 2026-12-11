export type ProductImageContentType = "image/webp" | "image/jpeg" | "image/png";
export type ProductImageVariant = {
  purpose: "catalog" | "detail";
  blob: Blob;
  contentType: ProductImageContentType;
  byteSize: number;
  width: number;
  height: number;
};

const VARIANTS = [
  { purpose: "catalog" as const, longestEdge: 640 },
  { purpose: "detail" as const, longestEdge: 1400 },
];
const MAX_BYTES = 2 * 1024 * 1024;
const QUALITY = 0.82;
const ACCEPTED_SOURCE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function dimensionsWithin(width: number, height: number, longestEdge: number) {
  const scale = Math.min(1, longestEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

// Safari may decode WebP but return PNG from canvas.toBlob. Inspect the bytes as well as the MIME label.
async function encodedType(blob: Blob): Promise<ProductImageContentType> {
  const prefix = blob.slice(0, 12);
  const buffer = typeof prefix.arrayBuffer === "function" ? await prefix.arrayBuffer() : await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new Error("The encoded product image could not be inspected."));
    reader.readAsArrayBuffer(prefix);
  });
  const bytes = new Uint8Array(buffer);
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.slice(start, end));
  const detected = ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP" ? "image/webp"
    : bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? "image/jpeg"
    : [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value) ? "image/png" : null;
  if (!detected || blob.type.toLowerCase() !== detected) throw new Error("The browser returned inconsistent image format information. Try another browser or photograph.");
  return detected;
}

async function decodeImage(blob: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; release: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob);
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch { /* Some mobile browsers cannot decode via ImageBitmap. Try their image decoder. */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("The selected product image could not be decoded."));
      image.src = url;
    });
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, release: () => { image.src = ""; URL.revokeObjectURL(url); } };
  } catch (error) { URL.revokeObjectURL(url); throw error; }
}

function canvasBlob(canvas: HTMLCanvasElement, type: ProductImageContentType, quality = QUALITY): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob && blob.size ? resolve(blob) : reject(new Error("The product image could not be encoded.")), type, quality);
  });
}

async function encode(canvas: HTMLCanvasElement, sourceType: string) {
  let blob: Blob;
  try { blob = await canvasBlob(canvas, "image/webp"); }
  catch { blob = await canvasBlob(canvas, sourceType === "image/jpeg" ? "image/jpeg" : "image/png"); }
  let contentType = await encodedType(blob);
  // A JPEG source has no transparency: avoid the large PNG fallback. PNG/WebP sources may have alpha.
  const opaquePng = () => {
    const pixels = canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data;
    if (!pixels) return false;
    for (let index = 3; index < pixels.length; index += 4) if (pixels[index] !== 255) return false;
    return true;
  };
  if (contentType === "image/png" && (sourceType === "image/jpeg" || (blob.size > MAX_BYTES && opaquePng()))) {
    blob = await canvasBlob(canvas, "image/jpeg");
    contentType = await encodedType(blob);
  }
  if (blob.size > MAX_BYTES && contentType !== "image/png") {
    blob = await canvasBlob(canvas, contentType, 0.68);
    contentType = await encodedType(blob);
  }
  if (blob.size > MAX_BYTES) throw new Error("The optimized product image is larger than 2 MB. Choose a smaller photograph.");
  return { blob, contentType };
}

export async function createProductImageVariants(file: File): Promise<ProductImageVariant[]> {
  if (!ACCEPTED_SOURCE_TYPES.has(file.type)) throw new Error("Choose a JPEG, PNG, or WebP product image.");
  const decoded = await decodeImage(file);
  try {
    if (decoded.width < 1 || decoded.height < 1) throw new Error("The selected product image has invalid dimensions.");
    const variants: ProductImageVariant[] = [];
    for (const variant of VARIANTS) {
      const size = dimensionsWithin(decoded.width, decoded.height, variant.longestEdge);
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      try {
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Image optimization is unavailable in this browser.");
        context.drawImage(decoded.source, 0, 0, size.width, size.height);
        const { blob, contentType } = await encode(canvas, file.type);
        // Verify the actual encoded dimensions before any signed upload is requested.
        const verified = await decodeImage(blob);
        try {
          if (verified.width !== size.width || verified.height !== size.height) throw new Error("The encoded product image dimensions do not match. Try another browser or photograph.");
          variants.push({ purpose: variant.purpose, blob, contentType, byteSize: blob.size, width: verified.width, height: verified.height });
        } finally { verified.release(); }
      } finally { canvas.width = 0; canvas.height = 0; }
    }
    return variants;
  } finally { decoded.release(); }
}
