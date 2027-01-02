import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import pg from "pg";
import argon2 from "argon2";
import { startDisposablePostgres } from "../../scripts/disposable-postgres.js";
import { seedBrowserFixtures } from "../../scripts/sql-test-fixtures.js";
import { addReleasePreviewFixtures } from "../../scripts/release1-preview-data.js";
import { schemaCheckConnection } from "../../scripts/check-production-schema.js";
import { migrationStatus } from "../../scripts/db-status.js";
import { readSchemaManifest,schemaDifferences } from "../../scripts/pg-schema-manifest.js";
import { PG_TEST_CONTEXT_FILE } from "./global-setup.js";
import { sampleProducts } from "../../scripts/sample-products.js";
import { e2eProducts } from "../../scripts/e2e-data.js";

const context = JSON.parse(readFileSync(PG_TEST_CONTEXT_FILE, "utf8")) as { url: string };
const pgTestUrl = context.url;

describe("direct PostgreSQL operational tooling",()=>{
  it("creates isolated browser fixtures, validates hierarchy, preserves UTC dates, and rejects reseeding",async()=>{
    const cluster=await startDisposablePostgres("qleaves_e2e",54369);
    try {
      const db=cluster.client();
      try {
        await db.connect();
        await expect(seedBrowserFixtures(db,{...cluster.identity,database:"qleaves_wrong"},"test-fixture-password")).rejects.toThrow();
        expect(await seedBrowserFixtures(db,cluster.identity,"test-fixture-password")).toEqual({products:sampleProducts.length+e2eProducts().length,orders:30});
        expect(await migrationStatus(db)).toEqual({applied:31,total:31,pending:[]});
        const admins=(await db.query<{passwordHash:string}>('SELECT "passwordHash" FROM public."AdminUser"')).rows;
        expect(admins).toHaveLength(1);
        expect(await argon2.verify(admins[0].passwordHash,"test-fixture-password")).toBe(true);
        expect((await db.query(`SELECT c.slug,p.slug AS product FROM public."Product" p JOIN public."ProductCategory" pc ON pc."productId"=p.id JOIN public."Category" c ON c.id=pc."categoryId" WHERE p.slug IN ('snake-plant','aloe-vera','e2e-outdoor-palm') ORDER BY p.slug`)).rows).toEqual([{slug:"hanging-plants-succulents",product:"aloe-vera"},{slug:"trees",product:"e2e-outdoor-palm"},{slug:"indoor-premium",product:"snake-plant"}]);
        expect((await db.query(`SELECT to_char("createdAt",'YYYY-MM-DD HH24:MI:SS') AS value FROM public."Product" WHERE slug='e2e-plant-001'`)).rows[0].value).toBe("2026-10-01 00:00:00");
        expect((await db.query('SELECT count(*)::int AS count FROM public."OrderItem"')).rows[0].count).toBe(30);
        const fixtureMedia = e2eProducts().flatMap(product => product.media.map(image => ({ slug: product.slug, url: image.url, purpose: image.purpose, sortOrder: image.sortOrder, width: image.width, height: image.height })));
        const storedMedia = (await db.query<{ slug: string; url: string; purpose: string; sortOrder: number; width: number; height: number }>(`SELECT p.slug, m.url, m.purpose, m."sortOrder", m.width, m.height FROM public."ProductMedia" m JOIN public."Product" p ON p.id=m."productId" WHERE p.slug LIKE 'e2e-%'`)).rows;
        const byProductAndOrder = (a: { slug: string; sortOrder: number }, b: { slug: string; sortOrder: number }) => a.slug.localeCompare(b.slug) || a.sortOrder - b.sortOrder;
        expect(storedMedia.sort(byProductAndOrder)).toEqual(fixtureMedia.sort(byProductAndOrder));
        expect(fixtureMedia.find(image => image.slug === "e2e-care-fern")).toMatchObject({width:480,height:640});
        await expect(seedBrowserFixtures(db,cluster.identity,"another-password")).rejects.toThrow(/fresh database/);
        await addReleasePreviewFixtures(db,cluster.identity);
        expect((await db.query('SELECT count(*)::int AS count FROM public."BlogArticle"')).rows[0].count).toBe(5);
        expect((await db.query('SELECT count(*)::int AS count FROM public."BlogImage"')).rows[0].count).toBe(5);
      } finally {await db.end();}
    } finally {await cluster.close();}
  },180000);
  it("compares an independent replay without modifying its target, detecting structural drift",async()=>{
    expect(()=>schemaCheckConnection("postgresql://fake:fake@example.test:5432/postgres")).toThrow();
    expect(()=>schemaCheckConnection("postgresql://fake:fake@127.0.0.1:5432/test?host=elsewhere")).toThrow();
    expect(()=>schemaCheckConnection("postgresql://fake:fake@aws-0-ap-south-1.pooler.supabase.com:6543/postgres")).toThrow();
    const reference=await startDisposablePostgres("qleaves_schema_reference",54359);
    try {
      const want=reference.client(),actual=new pg.Client(schemaCheckConnection(pgTestUrl));
      try {
        await want.connect();await actual.connect();
        const original=await readSchemaManifest(actual);
        expect(schemaDifferences(await readSchemaManifest(want),original)).toEqual([]);
        expect(await migrationStatus(actual)).toEqual({applied:31,total:31,pending:[]});
        expect(await readSchemaManifest(actual)).toEqual(original);
        await want.query('CREATE TABLE public."SchemaDriftFixture" (id integer)');
        expect(schemaDifferences(await readSchemaManifest(want),original).some(x=>x.includes("SchemaDriftFixture"))).toBe(true);
        expect(await readSchemaManifest(actual)).toEqual(original);
      } finally {await Promise.allSettled([want.end(),actual.end()]);}
    } finally {await reference.close();}
  },180000);
});
