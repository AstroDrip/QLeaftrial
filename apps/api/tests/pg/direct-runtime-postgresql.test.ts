import { rows } from "../../src/lib/db-query.js";
import type { ProductRow, ProductMediaRow } from "../../src/lib/db-rows.js";
import { fixtureWrite, requireRow, fixtureCount, insertFixture } from "../sql-fixtures.js";
import { closePool } from "../../src/lib/pg-pool.js";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { settleBackgroundWork } from "../../src/lib/after-response";
import { loggedInAgent, resetDatabase, seededProduct } from "../helpers";

// The legacy fixture client is an independent observer, not the application's database implementation.
// The entire suite uses the disposable PostgreSQL cluster and local storage mode.
const dataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6YJYAAAAASUVORK5CYII=";
const hash = (n: number) => n.toString(16).padStart(64, "0");
const product = { name: "Fixture Fern", slug: "direct-pg-fixture-fern", sku: "DIRECT-PG-FERN", description: "A fern for the direct PostgreSQL fixture.", category: "indoor-premium", priceQar: 90, imageDataUrl: dataUrl, imageAltText: "Fern fixture", contentHash: hash(1) };
const draft = { slug: "direct-pg-fixture-blog", title: "Fixture article", excerpt: "Fixture excerpt", author: "Fixture editor", topic: "Fixture", language: "en", content: [{ type: "paragraph", text: "Fixture **formatted** content" }], coverId: null, published: false };
const review = { customerName: "Fixture Customer", body: "The fixture plant arrived in excellent condition.", rating: 5 };

describe("direct SQL runtime against PostgreSQL", () => {
  beforeEach(async () => { await settleBackgroundWork(); await fixtureWrite("DELETE FROM public.\"BlogArticle\" WHERE \"slug\" IS NOT DISTINCT FROM $1",[draft.slug]); await resetDatabase(); });
  afterAll(async () => { await settleBackgroundWork(); await fixtureWrite("DELETE FROM public.\"BlogArticle\" WHERE \"slug\" IS NOT DISTINCT FROM $1",[draft.slug]); await resetDatabase(); await closePool(); });

  it("creates and edits products, returns public projections, and updates the catalogue", async () => {
    const admin = await loggedInAgent(), publicApi = request(createApp());
    const created = (await admin.post("/api/v1/admin/products").send(product).expect(201)).body;
    expect(created).toMatchObject({slug: product.slug, priceQar:90, assignedCategory:"indoor-premium", published:true});
    expect(await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[created.id])).not.toHaveProperty("costPrice");
    const detail = (await publicApi.get(`/api/v1/products/${product.slug}`).expect(200)).body;
    expect(detail).toMatchObject({id:created.id,priceQar:90,category:"indoor-premium"});
    expect(detail).not.toHaveProperty("costPrice");
    expect(detail).not.toHaveProperty("reviewNote");
    const results = (await publicApi.get("/api/v1/products").query({category:"indoor",q:"Fixture Fern"}).expect(200)).body;
    expect(results.items.map((item:{id:string})=>item.id)).toContain(created.id);
    await admin.patch(`/api/v1/admin/products/${created.id}`).send({priceQar:110,needsReview:true}).expect(200);
    const catalogue=(await publicApi.get("/api/v1/catalogue").expect(200)).body;
    expect(catalogue.products.find((item:{id:string})=>item.id===created.id)).toMatchObject({priceQar:110});
    expect(await fixtureCount("SELECT count(*) FROM public.\"AdminAuditLog\" WHERE \"action\" IS NOT DISTINCT FROM $1",["product.update"])).toBe(1);
    await admin.patch(`/api/v1/admin/products/${created.id}`).send({published:false}).expect(200);
    await publicApi.get(`/api/v1/products/${product.slug}`).expect(404);
  });

  it("preserves original photographs and framing across reorder and stale saves", async () => {
    const admin=await loggedInAgent();
    const created=(await admin.post("/api/v1/admin/products").send(product).expect(201)).body;
    const first=created.photos[0].key;
    const base=`/api/v1/admin/products/${created.id}/photos`;
    const added=(await admin.post(base).send({imageDataUrl:dataUrl,imageAltText:"Second fixture",contentHash:hash(2)}).expect(201)).body;
    const second=added.photos[1].key;
    const before=await rows<Pick<ProductMediaRow,"id"|"url">>("SELECT \"id\",\"url\" FROM public.\"ProductMedia\" WHERE \"productId\" IS NOT DISTINCT FROM $1 ORDER BY \"id\" ASC",[created.id]);
    const crop={x:.25,y:.25,width:.5,height:.5};
    await admin.patch(`${base}/${first}/framing`).send({crop,expectedCrop:null}).expect(200);
    await admin.patch(`${base}/${first}/framing`).send({crop:null,expectedCrop:null}).expect(409);
    const reordered=(await admin.put(`${base}/order`).send({keys:[second,first]}).expect(200)).body;
    expect(JSON.parse(reordered.photos[1].catalogueCrop)).toEqual(crop);
    expect(await rows<Pick<ProductMediaRow,"id"|"url">>("SELECT \"id\",\"url\" FROM public.\"ProductMedia\" WHERE \"productId\" IS NOT DISTINCT FROM $1 ORDER BY \"id\" ASC",[created.id])).toEqual(before);
  });

  it("issues sessions compatible with stored records and persists settings with audit", async () => {
    const admin=await loggedInAgent();
    await admin.get("/api/v1/auth/session").expect(200);
    expect(await fixtureCount("SELECT count(*) FROM public.\"Session\"",[])).toBe(1);
    await admin.put("/api/v1/admin/storefront-settings").send({orderingEnabled:false}).expect(200);
    expect((await request(createApp()).get("/api/v1/storefront/settings").expect(200)).body.orderingEnabled).toBe(false);
    expect(await fixtureCount("SELECT count(*) FROM public.\"AdminAuditLog\" WHERE \"action\" IS NOT DISTINCT FROM $1",["store.settings"])).toBe(1);
    await admin.post("/api/v1/auth/logout").expect(204);
    await admin.get("/api/v1/auth/session").expect(401);
    expect(await fixtureCount("SELECT count(*) FROM public.\"Session\"",[])).toBe(0);
  });

  it("preserves published-only review and blog access, including private draft image bytes", async () => {
    const admin=await loggedInAgent(),publicApi=request(createApp());
    const product = await seededProduct("house-plant");
    const visible = await insertFixture("Review", {
      ...review,
      productId: product.id,
      published: true,
      publicationConsentAt: new Date(),
      publicationConsentBy: "Fixture customer permission",
    });
    await insertFixture("Review", {
      ...review,
      customerName: "Private Fixture",
      productId: product.id,
      published: false,
    });
    expect((await publicApi.get("/api/v1/reviews").expect(200)).body.items.map((r:{id:string})=>r.id)).toEqual([visible.id]);
    const article=(await admin.post("/api/v1/admin/blog").send(draft).expect(201)).body;
    const endpoint=`/api/v1/admin/blog/${article.id}`;
    const image=(await admin.post(`${endpoint}/images`).send({dataUrl,alt:"Fixture image"}).expect(201)).body;
    expect(image).not.toHaveProperty("source");
    await publicApi.get(`/api/v1/blog/images/${image.id}`).expect(404);
    await admin.put(endpoint).send({...draft,coverId:image.id,published:true}).expect(200);
    expect((await publicApi.get(`/api/v1/blog/${draft.slug}`).expect(200)).body.content).toEqual(draft.content);
    await publicApi.get(`/api/v1/blog/images/${image.id}`).expect(200);
    await admin.put(endpoint).send({...draft,coverId:image.id}).expect(200);
    await publicApi.get(`/api/v1/blog/images/${image.id}`).expect(404);
  });
});
