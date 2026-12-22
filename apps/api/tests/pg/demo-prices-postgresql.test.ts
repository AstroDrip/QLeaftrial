import type { ProductRow } from "../../src/lib/db-rows.js";
import { fixtureWriteRow, fixtureCount } from "../sql-fixtures.js";
import { closePool } from "../../src/lib/pg-pool.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { clearOrderRateLimit } from "../../src/modules/orders/order-rate-limit";
import { resetDatabase, seededProduct, validOrder } from "../helpers";
import { PG_TEST_URL } from "./global-setup";
import { migrateRestoreSchema, repositoryMigrations } from "../../scripts/backup";

const migration = readFileSync(fileURLToPath(new URL("../../database/postgresql/migrations/9c_unset_demo_prices/migration.sql", import.meta.url)), "utf8");

describe("demo prices set to 0 (migration 9c)", () => {
  afterAll(() => closePool());
  it("preserves the historical price-migration behavior on its matching schema", async () => {
    const source = new URL(PG_TEST_URL);
    if (source.hostname !== "127.0.0.1" || source.pathname !== "/qleaves_test") throw new Error("Disposable test database required");
    const admin = new pg.Client({ connectionString: PG_TEST_URL });
    await admin.connect();
    const name = "qleaves_restore";
    let created = false;
    try {
      await admin.query(`CREATE DATABASE "${name}"`); created = true;
      const target = PG_TEST_URL.replace(/\/[^/]+$/, `/${name}`);
      const migrations = repositoryMigrations();
      await migrateRestoreSchema(target, migrations.slice(0, migrations.indexOf("9l_remove_obsolete_product_fields")));
      const db = new pg.Client({ connectionString: target }); await db.connect();
      try {
        await db.query(`INSERT INTO "Product" (id,slug,sku,name,description,category,"priceQar","costPrice","compareAtPriceQar",published,"updatedAt") VALUES ('a','a','A','A','Test','Indoor',99,0,150,true,now()),('b','b','B','B','Test','Indoor',99,0,null,false,now()),('c','c','C','C','Test','Indoor',100,0,null,true,now())`);
        await db.query(migration);
        const result = await db.query('SELECT id,"priceQar","compareAtPriceQar",published FROM "Product" ORDER BY id');
        expect(result.rows).toEqual([{id:"a",priceQar:0,compareAtPriceQar:null,published:true},{id:"b",priceQar:0,compareAtPriceQar:null,published:false},{id:"c",priceQar:100,compareAtPriceQar:null,published:true}]);
      } finally { await db.end(); }
    } finally { try { if (created) await admin.query(`DROP DATABASE "${name}"`); } finally { await admin.end(); } }
  }, 180_000);
  it("shows a published zero-price plant without permitting an order", async () => {
    await resetDatabase(); await clearOrderRateLimit();
    const product = await seededProduct("snake-plant");
    await fixtureWriteRow<ProductRow>('UPDATE public."Product" SET "priceQar"=$1,published=true,"updatedAt"=$2 WHERE id=$3 RETURNING *',[0,new Date(),product.id]);
    const shown = await request(createApp()).get(`/api/v1/products/${product.slug}`).expect(200);
    expect(shown.body).toMatchObject({ priceQar: 0 });
    expect(shown.body).not.toHaveProperty("compareAtPriceQar");
    const order = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `pg-${crypto.randomUUID()}`).send(validOrder({ items: [{ productId: product.id, quantity: 1 }] }));
    expect(order.status).toBe(400);
    expect(await fixtureCount('SELECT count(*) FROM public."Order"',[])).toBe(0);
  });
});
