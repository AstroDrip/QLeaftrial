import { usesNetworkStorage } from "../../lib/storage-mode.js";
import { randomUUID } from "node:crypto";
import { cropFitsImage, type CatalogueCrop } from "../../lib/photo-framing.js";
import { rows,first,execute,transaction } from "../../lib/db-query.js";
import { isCommitUncertain,type QueryExecutor } from "../../lib/pg-transaction.js";
import { getPool } from "../../lib/pg-pool.js";
import { insertMedia,mediaColumns,touchProduct } from "./admin-product.repository.js";
import { ApiError } from "../../middleware/error-handler.js";
import { MAX_PRODUCT_PHOTOS, groupPhotos } from "../../lib/product-photos.js";
import { referencedPaths } from "./product-storage-sweep.js";
import { removeStoredProductImage, storagePathFromPublicUrl, storeProductImage } from "./product-image-storage.js";
import { finalizeProductImages, removeProductImagePaths, type FinalProductImage, type StagedProductImage } from "./product-upload.service.js";

// A product's photographs in admin: up to three, each saved as a catalogue-size and a detail-size file that share a
// photoKey. Every change (add, replace, remove, reorder, describe) is one database transaction that rewrites the
// product's sort order as photo 1 (catalogue, detail), photo 2 (catalogue, detail), photo 3, so the first photograph is
// always the main one. Image files are copied into place before the transaction and removed if it fails; files a
// change made unused are deleted only after it has committed. Nothing here moves image bytes through the API: the
// browser uploads both sizes straight to storage with signed links (finalizeProductImages checks and moves them).

export type MediaRecord = {
  id: string; url: string; altText: string; width: number | null; height: number | null;
  purpose: string | null; sortOrder: number; photoKey: string | null; contentHash: string | null; catalogueCrop?: string | null;
};

export type AdminPhoto = {
  /** Stable for this photograph: its photoKey, or for an older photograph without one, an id derived from its first file. */
  key: string;
  url: string;
  detailUrl: string | null;
  altText: string;
  width: number | null;
  height: number | null;
  contentHash: string | null; catalogueCrop?: string | null;
};

const keyOf = (photo: MediaRecord[]) => photo[0].photoKey ?? `file-${photo[0].id}`;

export function photosFromMedia(media: MediaRecord[]): AdminPhoto[] {
  return groupPhotos([...media].sort((a, b) => a.sortOrder - b.sortOrder)).map((photo) => {
    const catalog = photo.find((item) => item.purpose === "catalog") ?? photo[0];
    const detail = photo.find((item) => item.purpose === "detail") ?? null;
    return { key: keyOf(photo), url: catalog.url, detailUrl: detail?.url ?? null, altText: catalog.altText, width: catalog.width, height: catalog.height, catalogueCrop: catalog.catalogueCrop ?? null, contentHash: catalog.contentHash ?? detail?.contentHash ?? null };
  });
}

export type PhotoUpload = { stagedImages?: StagedProductImage[]; imageDataUrl?: string; imageAltText: string; contentHash?: string; catalogueCrop?: CatalogueCrop };

/** New file rows for one photograph (not yet saved), with a fresh photoKey. */
type NewRow = { url: string; altText: string; width?: number; height?: number; purpose?: string; photoKey: string; contentHash?: string; catalogueCrop?: string };

function rowsFor(finalized: FinalProductImage[], legacyUrl: string | undefined, upload: PhotoUpload): NewRow[] {
  const photoKey = randomUUID();
  const common = { altText: upload.imageAltText, photoKey, ...(upload.contentHash ? { contentHash: upload.contentHash } : {}), ...(upload.catalogueCrop ? { catalogueCrop: JSON.stringify(upload.catalogueCrop) } : {}) };
  if (!finalized.length) return [{ url: legacyUrl!, ...common }];
  return [...finalized]
    .sort((left, right) => (left.purpose === "catalog" ? -1 : right.purpose === "catalog" ? 1 : 0))
    .map((image) => ({ url: image.url, width: image.width, height: image.height, purpose: image.purpose, ...common }));
}

/** Puts the uploaded files in place (or stores the development data URL). Undone by `discard` if the change fails. */
async function prepareUpload(upload: PhotoUpload, slug: string) {
  if (usesNetworkStorage() && upload.imageDataUrl) {
    throw new ApiError(400, "VALIDATION_ERROR", "Production photos must be uploaded as staged image sizes");
  }
  const finalized = upload.stagedImages ? await finalizeProductImages(upload.stagedImages, slug) : [];
  const legacy = upload.imageDataUrl ? await storeProductImage(upload.imageDataUrl, slug) : undefined;
  return {
    rows: rowsFor(finalized, legacy?.url, upload),
    discard: () => Promise.allSettled([
      removeProductImagePaths(finalized.map((image) => image.storagePath)),
      ...(legacy ? [removeStoredProductImage(legacy)] : []),
    ]),
    stagingPaths: upload.stagedImages?.map((image) => image.stagingPath) ?? [],
  };
}

/** Best effort after a committed change: files nothing points to any more, and staging copies. */
async function removeUnusedFiles(urls: string[], stagingPaths: string[] = []) {
  try {
    const paths = [...urls.map(storagePathFromPublicUrl).filter((path): path is string => Boolean(path)), ...stagingPaths];
    if (!paths.length) return;
    const referenced = await referencedPaths();
    await removeProductImagePaths([...new Set(paths)].filter(path => !referenced.has(path)));
  } catch (error) {
    console.error(JSON.stringify({ level: "error", event: "product-photo-cleanup-failed", errorType: error instanceof Error ? error.name : typeof error }));
  }
}

type Layout = Array<Array<{ id: string } | NewRow>>;

/**
 * Rewrites the product's photographs to exactly `layout`, in order: existing rows get their new positions (and a
 * photoKey if they had none), new rows are created, rows left out are deleted. Positions are first moved out of the
 * way so the (productId, sortOrder) uniqueness never collides mid-way.
 */
async function writeLayout(tx:QueryExecutor,productId:string,current:MediaRecord[],layout:Layout){
  const kept=new Set(layout.flat().flatMap(row=>"id" in row?[row.id]:[]));
  const removed=current.filter(row=>!kept.has(row.id)).map(row=>row.id);
  if(removed.length)await execute('DELETE FROM public."ProductMedia" WHERE "productId"=$1 AND "id"=ANY($2::text[])',[productId,removed],tx);
  // Assign unique temporary positions outside the current range, then write final positions.
  // The old fixed +10000 could collide with a legacy sort order already occupying that range.
  const occupied=new Set(current.map(row=>row.sortOrder));const temporary=new Map<string,number>();let candidate=-2147483648;
  for(const row of current.filter(row=>kept.has(row.id))){while(occupied.has(candidate))candidate++;temporary.set(row.id,candidate++);}
  for(const [id,position] of temporary)await execute('UPDATE public."ProductMedia" SET "sortOrder"=$1 WHERE "id"=$2 AND "productId"=$3',[position,id,productId],tx);
  let position=0;
  for(const photo of layout){
    const legacyKey=photo.some(row=>"id" in row&&!current.find(item=>item.id===row.id)?.photoKey)?randomUUID():null;
    for(const row of photo){
      if("id" in row){const existing=current.find(item=>item.id===row.id)!;
        await execute('UPDATE public."ProductMedia" SET "sortOrder"=$1,"photoKey"=$2,"updatedAt"=$3 WHERE "id"=$4 AND "productId"=$5',[position,existing.photoKey??legacyKey,new Date(),row.id,productId],tx);
      }else await insertMedia(tx,productId,{...row,sortOrder:position});
      position++;
    }
  }
  await touchProduct(tx,productId);
}
async function loadForChange(tx:QueryExecutor,productId:string,lock=false):Promise<{slug:string;media:MediaRecord[]}>{
  const product=await first<{slug:string}>(`SELECT "slug" FROM public."Product" WHERE "id"=$1${lock?" FOR UPDATE":""}`,[productId],tx);
  if(!product)throw new ApiError(404,"PRODUCT_NOT_FOUND","Product not found");
  const media=await rows<MediaRecord>(`SELECT ${mediaColumns} FROM public."ProductMedia" WHERE "productId"=$1 ORDER BY "sortOrder"`,[productId],tx);
  return {...product,media};
}

function groups(media: MediaRecord[]): MediaRecord[][] {
  return groupPhotos(media);
}

function findPhoto(media: MediaRecord[], key: string): { photos: MediaRecord[][]; index: number } {
  const photos = groups(media);
  const index = photos.findIndex((photo) => keyOf(photo) === key);
  if (index < 0) throw new ApiError(404, "PHOTO_NOT_FOUND", "Photo not found");
  return { photos, index };
}

function assertNotDuplicate(media: MediaRecord[], contentHash: string | undefined, except?: MediaRecord[]) {
  if (!contentHash) return;
  const skip = new Set(except?.map((row) => row.id));
  if (media.some((row) => row.contentHash === contentHash && !skip.has(row.id))) {
    throw new ApiError(409, "DUPLICATE_PHOTO", "This photograph is already on this product");
  }
}

const asLayout = (photos: MediaRecord[][]): Layout => photos.map((photo) => photo.map((row) => ({ id: row.id })));

/** Adds a photograph after the existing ones (at most three in all). */
export async function addProductPhoto(productId: string, upload: PhotoUpload) {
  const before = await loadForChange(getPool(), productId);
  if (groups(before.media).length >= MAX_PRODUCT_PHOTOS) throw new ApiError(409, "PHOTO_LIMIT", `A product can have up to ${MAX_PRODUCT_PHOTOS} photos`);
  assertNotDuplicate(before.media, upload.contentHash);
  const prepared = await prepareUpload(upload, before.slug);
  try {
    await transaction(async tx => {
      const now = await loadForChange(tx, productId, true);
      const photos = groups(now.media);
      if (photos.length >= MAX_PRODUCT_PHOTOS) throw new ApiError(409, "PHOTO_LIMIT", `A product can have up to ${MAX_PRODUCT_PHOTOS} photos`);
      assertNotDuplicate(now.media, upload.contentHash);
      await writeLayout(tx, productId, now.media, [...asLayout(photos), prepared.rows]);
    });
  } catch (error) {
    if (!isCommitUncertain(error)) await prepared.discard();
    throw error;
  }
  await removeUnusedFiles([], prepared.stagingPaths);
}

/** Replaces one photograph in its place; the others are untouched. */
export async function replaceProductPhoto(productId: string, key: string, upload: PhotoUpload) {
  const before = await loadForChange(getPool(), productId);
  const target = findPhoto(before.media, key);
  assertNotDuplicate(before.media, upload.contentHash, target.photos[target.index]);
  const prepared = await prepareUpload(upload, before.slug);
  let replaced: MediaRecord[] = [];
  try {
    await transaction(async tx => {
      const now = await loadForChange(tx, productId, true);
      const { photos, index } = findPhoto(now.media, key);
      assertNotDuplicate(now.media, upload.contentHash, photos[index]);
      replaced = photos[index];
      const layout = asLayout(photos);
      layout[index] = prepared.rows;
      await writeLayout(tx, productId, now.media, layout);
    });
  } catch (error) {
    if (!isCommitUncertain(error)) await prepared.discard();
    throw error;
  }
  await removeUnusedFiles(replaced.map((row) => row.url), prepared.stagingPaths);
}

/** Removes one photograph. The last one cannot be removed: every product keeps at least one photo. */
export async function removeProductPhoto(productId: string, key: string) {
  let removed: MediaRecord[] = [];
  await transaction(async tx => {
    const now = await loadForChange(tx, productId, true);
    const { photos, index } = findPhoto(now.media, key);
    if (photos.length <= 1) throw new ApiError(409, "LAST_PHOTO", "A product needs at least one photo. Replace this one instead");
    removed = photos[index];
    await writeLayout(tx, productId, now.media, asLayout(photos.filter((_, position) => position !== index)));
  });
  await removeUnusedFiles(removed.map((row) => row.url));
}

/** Puts the photographs in the given order; the first becomes the main photo. Every current photo must be listed once. */
export async function reorderProductPhotos(productId: string, keys: string[]) {
  await transaction(async tx => {
    const now = await loadForChange(tx, productId, true);
    const photos = groups(now.media);
    const byKey = new Map(photos.map((photo) => [keyOf(photo), photo]));
    if (keys.length !== photos.length || new Set(keys).size !== keys.length || keys.some((key) => !byKey.has(key))) {
      throw new ApiError(409, "PHOTOS_CHANGED", "The photos changed while you were arranging them. Reload and try again");
    }
    await writeLayout(tx, productId, now.media, asLayout(keys.map((key) => byKey.get(key)!)));
  });
}

/** The description a screen reader hears for one photograph (both of its files). */
export async function describeProductPhoto(productId: string, key: string, altText: string) {
  await transaction(async tx => {
    const now = await loadForChange(tx, productId, true);
    const { photos, index } = findPhoto(now.media, key);
    await execute('UPDATE public."ProductMedia" SET "altText"=$1,"updatedAt"=$2 WHERE "productId"=$3 AND "id"=ANY($4::text[])',[altText,new Date(),productId,photos[index].map(row=>row.id)],tx);
    await touchProduct(tx,productId);
  });
}

/** Save one photograph's framing on both variants; only catalogue rendering consumes it. */
export async function frameProductPhoto(productId: string, key: string, crop: CatalogueCrop | null, expectedCrop: string | null) {
  await transaction(async tx => {
    const now = await loadForChange(tx, productId, true);
    const { photos, index } = findPhoto(now.media, key);
    const photo = photos[index];
    const catalog = photo.find(row => row.purpose === "catalog") ?? photo[0];
    if ((catalog.catalogueCrop ?? null) !== expectedCrop) throw new ApiError(409, "PHOTOS_CHANGED", "Framing changed. Reload and try again");
    if (crop && catalog.width && catalog.height && !cropFitsImage(crop, catalog.width, catalog.height)) {
      throw new ApiError(400, "VALIDATION_ERROR", "Choose a square crop with at most 10x zoom");
    }
    const written=await execute('UPDATE public."ProductMedia" SET "catalogueCrop"=$1,"updatedAt"=$2 WHERE "productId"=$3 AND "id"=ANY($4::text[]) AND "catalogueCrop" IS NOT DISTINCT FROM $5',[crop?JSON.stringify(crop):null,new Date(),productId,photo.map(row=>row.id),expectedCrop],tx);
    if(written!==photo.length)throw new ApiError(409,"PHOTOS_CHANGED","Photos changed. Reload and try again");
    await touchProduct(tx,productId);
  });
}
