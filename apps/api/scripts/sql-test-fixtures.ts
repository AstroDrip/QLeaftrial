// Only synthetic data for freshly created disposable tooling clusters; no production import path.
import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import type pg from "pg";
import { execute, rows, first } from "../src/lib/db-query.js";
import { insertProduct, insertMedia, type NewMedia, type ProductPatch } from "../src/modules/admin/admin-product.repository.js";
import { ensureCategoryTree } from "../src/modules/products/category.repository.js";
import { insertOrderItem } from "../src/modules/orders/order.repository.js";
import type { ProductRow } from "../src/lib/db-rows.js";
import { assertDisposable, type DisposableIdentity } from "./sql-migrations.js";
import { sampleProducts } from "./sample-products.js";
import { e2eOrders, e2eProducts } from "./e2e-data.js";

type FixtureProduct = ProductPatch & Pick<ProductRow,"slug"|"sku"|"name"|"description"|"category"|"priceQar"|"costPrice"|"published"> & {createdAt?:Date};

export async function addFixtureProduct(db: pg.Client, product: FixtureProduct, media: readonly NewMedia[], categoryId: string): Promise<string> {
  // This is only called inside seed transactions after cluster identity is verified.
  const id = await insertProduct(db, product);
  if (product.createdAt) await execute('UPDATE public."Product" SET "createdAt"=$1 WHERE "id"=$2', [product.createdAt,id],db);
  await execute('INSERT INTO public."ProductCategory" ("productId","categoryId","sortOrder") VALUES ($1,$2,10000)', [id,categoryId],db);
  for (const image of media) await insertMedia(db,id,image);
  return id;
}

export async function seedBrowserFixtures(db: pg.Client, identity: DisposableIdentity, password: string) {
  if (identity.database !== "qleaves_e2e" || identity.port !== 54369) throw new Error("Expected the browser fixture cluster");
  await assertDisposable(db,identity);
  const passwordHash = await argon2.hash(password);
  await db.query("BEGIN");
  try {
    if ((await first<{occupied:boolean}>('SELECT EXISTS (SELECT 1 FROM public."Product") OR EXISTS (SELECT 1 FROM public."AdminUser") OR EXISTS (SELECT 1 FROM public."Order") AS occupied',[],db))?.occupied !== false) throw new Error("Browser fixtures require a fresh database");
    const categories = await ensureCategoryTree(db);
    const categoryId = (slug:string) => { const id=categories.get(slug); if(!id)throw new Error("Fixture category missing"); return id; };
    for (const {media,...product} of sampleProducts) {
      await addFixtureProduct(db,{...product,published:true},[{...media,sortOrder:0}],categoryId(product.slug === "aloe-vera" ? "hanging-plants-succulents" : "indoor-premium"));
    }
    await execute('INSERT INTO public."AdminUser" ("id","email","name","passwordHash","updatedAt") VALUES ($1,$2,$3,$4,$5)',[randomUUID(),"admin@qleaves.local","QLeaves Development Admin",passwordHash,new Date()],db);
    for (const {media,...product} of e2eProducts()) {
      await addFixtureProduct(db,product,media,categoryId(product.category === "Outdoor Plants" ? "trees" : product.category === "Table Top Plants" ? "office-plants" : "indoor-premium"));
    }
    const products = await rows<Pick<ProductRow,"id"|"name"|"sku"|"priceQar">>('SELECT "id","name","sku","priceQar" FROM public."Product" WHERE "published" AND "priceQar">0 ORDER BY "slug" LIMIT 5',[],db);
    if (!products.length) throw new Error("No browser product fixtures");
    for (const order of e2eOrders(products)) {
      const id=randomUUID();
      await execute('INSERT INTO public."Order" ("id","orderNumber","customerName","phone","email","addressLine1","area","paymentMethod","status","paymentStatus","subtotalQar","deliveryFeeQar","createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',[id,order.orderNumber,order.customerName,order.phone,order.email,order.addressLine1,order.area,order.paymentMethod,order.status,order.paymentStatus,order.subtotalQar,order.deliveryFeeQar,order.createdAt,new Date()],db);
      for (const line of order.items.create) await insertOrderItem(db,id,line);
    }
    const result = await first<{products:number;orders:number}>('SELECT (SELECT count(*)::int FROM public."Product") AS products,(SELECT count(*)::int FROM public."Order") AS orders',[],db);
    if (result?.products !== sampleProducts.length+e2eProducts().length || result.orders !== 30) throw new Error("Browser fixture totals differ");
    await db.query("COMMIT");
    return result;
  } catch (error) { await db.query("ROLLBACK").catch(()=>undefined); throw error; }
}
