import { rows, first } from "../src/lib/db-query.js";
import type { ProductRow } from "../src/lib/db-rows.js";
import { insertFixtures, requireRow, attachOne, withSpaces, attachAll, withMedia, attachOptional, fixtureCount, insertProductFixture, fixtureWriteRow } from "./sql-fixtures.js";
import { closePool } from "../src/lib/pg-pool.js";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { applyCatalogUpdates, importCatalog, readCatalog, readCatalogUpdates } from "../scripts/import-catalog";
import { resetDatabase, seededProduct, validOrder } from "./helpers";
import { createApp } from "../src/app";
import request from "supertest";

describe("client catalogue import", () => {
  beforeEach(resetDatabase);
  afterAll(() => closePool());

  it("preserves admin edits and shared space relationships on repeat import", async () => {
    const entry = readCatalog()[0];
    await importCatalog([entry]);
    const edited=await fixtureWriteRow<ProductRow>('UPDATE public."Product" SET name=$1,"priceQar"=37,published=false,"updatedAt"=$2 WHERE slug=$3 RETURNING *',["Owner-edited fixture",new Date(),entry.slug]);
    await insertFixtures("ProductSpace",[{productId:edited.id,space:"desk"},{productId:edited.id,space:"shelf"}]);
    await importCatalog([entry]);
    const stored = await attachOne(requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",[entry.slug]),withSpaces);
    expect(stored).toMatchObject({ name: "Owner-edited fixture", priceQar: 37, published: false });
    expect(stored.spaces.map(item => item.space).sort()).toEqual(["desk", "shelf"]);
  });

  it("ships a photo file for every catalogue image", () => {
    for (const product of readCatalog()) {
      for (const media of product.media) {
        expect(existsSync(fileURLToPath(new URL(`../../web/public${media.url}`, import.meta.url))), media.url).toBe(true);
      }
    }
  });

  it("preserves every existing product, including samples and ordered products", async () => {
    const ordered = await seededProduct("house-plant");
    await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ items: [{ productId: ordered.id, quantity: 1 }] }));

    const before = await attachAll(rows<ProductRow>("SELECT * FROM public.\"Product\" ORDER BY \"id\" ASC",[]),withMedia);
    const result = await importCatalog();

    const catalog = readCatalog();
    expect(result.created).toBe(catalog.filter(row => !before.some(existing => existing.sku === row.sku || existing.slug === row.slug)).length);
    expect(await attachAll(rows<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\"=ANY($1::text[]) ORDER BY \"id\" ASC",[before.map(row => row.id)]),withMedia)).toEqual(before);
    expect(result.removed).toBe(0);
    expect(result.unpublished).toBe(0);
    const imported = await attachOptional(first<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",[catalog[0].slug]),withMedia);
    expect(imported?.media.length).toBe(catalog[0].media.length);
  });

  it("adds the eight bougainvillea photos as unpublished Outdoor Plants drafts named by colour, with no price", async () => {
    await importCatalog();

    const drafts = await attachAll(rows<ProductRow>("SELECT * FROM public.\"Product\" WHERE left(\"slug\",length($1))=$1 AND \"published\" IS NOT DISTINCT FROM $2 ORDER BY \"slug\" ASC",["bougainvillea-",false]),withMedia);

    expect(drafts).toHaveLength(8);
    expect(await fixtureCount("SELECT count(*) FROM public.\"Product\" WHERE \"category\" IS NOT DISTINCT FROM $1",["Hybrid Bougainvillea"])).toBe(0);
    for (const draft of drafts) {
      expect(draft).toMatchObject({ published: false, priceQar: 0, costPrice: 0, category: "Outdoor Plants", needsReview: true });
      expect(draft.name).toMatch(/^Bougainvillea /);
      expect(draft.sku).toMatch(/^HB-DRAFT-\d$/);
      expect(draft.media.map((media) => media.purpose)).toEqual(["catalog", "detail"]);
      // Upright photos keep their own proportions instead of being squared.
      for (const media of draft.media) expect(media.height! / media.width!).toBeGreaterThan(1.1);
    }
    // The live pink bougainvillea is still there and still published.
    expect(await first<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",["bougainvillea-pink"])).toMatchObject({ published: true });
  });

  it("adds every new plant from the client's photos as a hidden draft with no price", async () => {
    await importCatalog();

    const drafts = await attachAll(rows<ProductRow>("SELECT * FROM public.\"Product\" WHERE left(\"sku\",length($1))=$1",["QL-0"]),withMedia);
    expect(drafts).toHaveLength(88);
    for (const draft of drafts) {
      expect(draft).toMatchObject({ published: false, priceQar: 0 });
      expect(draft.media.length).toBeGreaterThanOrEqual(2);
      expect(draft.descriptionAr && draft.nameAr).toBeTruthy();
    }
    // Nothing unpublished reaches customers.
    const listing = await request(createApp()).get("/api/v1/products?q=Calathea");
    expect(listing.body.items.every((item: { slug: string }) => !drafts.some((draft) => draft.slug === item.slug))).toBe(true);
  });

  it("renames earlier untouched drafts instead of duplicating them, and leaves edited ones alone", async () => {
    const old = (slug: string, name: string) => insertProductFixture({ slug, sku: slug.toUpperCase(), name, description: "Draft listing", category: "Hybrid Bougainvillea", priceQar: 0, costPrice: 0, published: false,
        media: { create: [{ url: `/media/plants/${slug}-640.webp`, altText: name, sortOrder: 0 }] } });
    await old("hybrid-bougainvillea-3", "Hybrid Bougainvillea 3");
    await old("hybrid-bougainvillea-5", "My purple one"); // renamed in admin by the shop

    const result = await applyCatalogUpdates();
    await importCatalog();

    expect(result.renamed).toBe(1);
    expect(result.skipped).toContain("hybrid-bougainvillea-5");
    expect(await first<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",["bougainvillea-orange"])).toMatchObject({ name: "Bougainvillea Orange", category: "Outdoor Plants", sku: "HYBRID-BOUGAINVILLEA-3" });
    expect(await fixtureCount("SELECT count(*) FROM public.\"Product\" WHERE \"slug\" IS NOT DISTINCT FROM $1",["hybrid-bougainvillea-3"])).toBe(0);
    expect(await first<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",["hybrid-bougainvillea-5"])).toMatchObject({ name: "My purple one" });
  });

  it("swaps in the client's photo only while a listing still has its original photo", async () => {
    const updates = readCatalogUpdates();
    const original = updates.photoUpdates["aloe-vera"].expectedCurrent;
    const make = (slug: string, urls: string[]) => insertProductFixture({ slug, sku: `T-${slug}`.toUpperCase(), name: slug, description: "Existing listing", category: "Outdoor Plants", priceQar: 25, costPrice: 0, published: true,
        media: { create: urls.map((url, sortOrder) => ({ url, altText: "Aloe", sortOrder })) } });
    await make("aloe-vera", original);
    await make("spider-plant", ["/media/uploads/shop-chosen-photo.webp"]);

    const initial = await applyCatalogUpdates(updates);
    const again = await applyCatalogUpdates(updates);

    const aloe = await attachOptional(first<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",["aloe-vera"]),withMedia);
    expect(aloe?.media.map((media) => media.url)).toEqual(updates.photoUpdates["aloe-vera"].media.map((media) => media.url));
    expect(aloe?.media[0].altText).toBe("Aloe");
    expect(initial.photosReplaced).toBe(1);
    expect(again.photosReplaced).toBe(0);
    expect(initial.skipped).toContain("spider-plant");
    const spider = await attachOptional(first<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",["spider-plant"]),withMedia);
    expect(spider?.media.map((media) => media.url)).toEqual(["/media/uploads/shop-chosen-photo.webp"]);
  });

  it("does not overwrite products that already exist", async () => {
    await importCatalog();
    const slug = readCatalog()[0].slug;
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"priceQar\"=$1,\"updatedAt\"=$2 WHERE \"slug\" IS NOT DISTINCT FROM $3 RETURNING *",[999,new Date(),slug]);

    const again = await importCatalog();

    expect(again.created).toBe(0);
    expect(await first<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",[slug])).toMatchObject({ priceQar: 999 });
  });
});
