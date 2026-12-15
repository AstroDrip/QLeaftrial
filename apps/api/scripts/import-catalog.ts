import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { first,rows,execute,transaction } from "../src/lib/db-query.js";
import { closePool } from "../src/lib/pg-pool.js";
import { insertProduct,insertMedia } from "../src/modules/admin/admin-product.repository.js";
import { compareUpdateProduct } from "../src/lib/content-repository.js";
import type { ProductRow,ProductMediaRow } from "../src/lib/db-rows.js";
import { assertFixtureTarget } from "./fixture-target.js";

type CatalogMedia = { url: string; purpose: string; width: number; height: number };
type CatalogProduct = {
  slug: string;
  sku: string;
  name: string;
  nameAr: string | null;
  description: string;
  category: string;
  categoryAr: string | null;
  light: string | null;
  lightAr: string | null;
  descriptionAr?: string | null;
  scientificName?: string | null;
  watering?: string | null;
  wateringAr?: string | null;
  careLevel?: string | null;
  placement?: string | null;
  needsReview?: boolean;
  reviewNote?: string | null;
  priceQar: number;
  published: boolean;
  // Legacy catalogue input only; never persist inventory in the current reseller model.
  stock?: number;
  altText: string;
  media: CatalogMedia[];
};

// Imported from the client's previous WooCommerce store (sparkleplante.qa).
// The old store had no cost prices; the shop sets real costs in admin.
const IMPORTED_COST_PRICE = 0;

// The development sample catalogue that this import replaces.
const SAMPLE_SLUGS = ["house-plant", "fiddle-leaf-fig", "snake-plant", "monstera-deliciosa", "aloe-vera", "peace-lily"];

export function readCatalog(): CatalogProduct[] {
  return JSON.parse(readFileSync(new URL("../prisma/catalog.json", import.meta.url), "utf8")) as CatalogProduct[];
}

type CatalogUpdates = {
  // Existing listings whose photo is replaced by the client's own; applied only while the listing still has
  // exactly the photos it was imported with, so a photo chosen in admin is never overwritten.
  photoUpdates: Record<string, { expectedCurrent: string[]; media: CatalogMedia[] }>;
  // Earlier drafts that are renamed and recategorised; applied only to drafts nobody has edited or published.
  draftRenames: Record<string, Partial<CatalogProduct> & { slug: string; name: string }>;
};

export function readCatalogUpdates(): CatalogUpdates {
  return JSON.parse(readFileSync(new URL("../prisma/catalog-updates.json", import.meta.url), "utf8")) as CatalogUpdates;
}

const UNTOUCHED_DRAFT_NAME = /^Hybrid Bougainvillea \d+$/;

export async function applyCatalogUpdates(updates = readCatalogUpdates()): Promise<{ renamed: number; photosReplaced: number; skipped: string[] }> {
  return transaction(async tx=>{
    await assertFixtureTarget(tx);
    let renamed=0,photosReplaced=0;const skipped:string[]=[];
    for(const [oldSlug,data] of Object.entries(updates.draftRenames)){
      const draft=await first<ProductRow>('SELECT * FROM public."Product" WHERE slug=$1 FOR UPDATE',[oldSlug],tx);
      if(!draft)continue;
      const taken=await first('SELECT id FROM public."Product" WHERE slug=$1',[data.slug],tx);
      if(draft.published||taken||!UNTOUCHED_DRAFT_NAME.test(draft.name)||await first('SELECT id FROM public."OrderItem" WHERE "productId"=$1 LIMIT 1',[draft.id],tx)){skipped.push(oldSlug);continue;}
      const {slug,name,nameAr,category,categoryAr,light,lightAr,description,descriptionAr,scientificName,watering,wateringAr,careLevel,placement,needsReview,reviewNote}=data;
      if((await compareUpdateProduct(tx,{id:draft.id,updatedAt:draft.updatedAt},{slug,name,nameAr,category,categoryAr,light,lightAr,description,descriptionAr,scientificName,watering,wateringAr,careLevel,placement,needsReview,reviewNote})).count!==1)throw new Error('Concurrent draft change');
      await execute('UPDATE public."ProductMedia" SET "altText"=$1,"updatedAt"=$2 WHERE "productId"=$3',[name,new Date(),draft.id],tx);renamed++;
    }
    for(const [slug,update] of Object.entries(updates.photoUpdates)){
      const product=await first<ProductRow>('SELECT * FROM public."Product" WHERE slug=$1 FOR UPDATE',[slug],tx);if(!product)continue;
      const media=await rows<ProductMediaRow>('SELECT * FROM public."ProductMedia" WHERE "productId"=$1 ORDER BY "sortOrder"',[product.id],tx);
      const current=media.map(m=>m.url);if(current.length===update.media.length&&current.every((url,i)=>url===update.media[i].url))continue;
      if(current.length!==update.expectedCurrent.length||!current.every((url,i)=>url===update.expectedCurrent[i])){skipped.push(slug);continue;}
      await execute('DELETE FROM public."ProductMedia" WHERE "productId"=$1',[product.id],tx);
      for(const [sortOrder,image] of update.media.entries())await insertMedia(tx,product.id,{...image,altText:media[0]?.altText??product.name,sortOrder});
      photosReplaced++;
    }
    return {renamed,photosReplaced,skipped};
  });
}
export async function importCatalog(catalog = readCatalog()): Promise<{ created: number; existing: number; removed: number; unpublished: number }> {
  return transaction(async tx=>{
    await assertFixtureTarget(tx);
    let created=0;
    for(const {media,altText,stock,...fields} of catalog){
      if(await first('SELECT id FROM public."Product" WHERE slug=$1 OR sku=$2',[fields.slug,fields.sku],tx))continue;
      const id=await insertProduct(tx,{...fields,costPrice:IMPORTED_COST_PRICE});
      for(const [sortOrder,image] of media.entries())await insertMedia(tx,id,{...image,altText,sortOrder});
      created++;
    }
    return {created,existing:catalog.length-created,removed:0,unpublished:0};
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(`Catalogue import: ${JSON.stringify(await importCatalog())}`);}catch{console.error('Fixture import failed');process.exitCode=1;}finally{await closePool();}
}
