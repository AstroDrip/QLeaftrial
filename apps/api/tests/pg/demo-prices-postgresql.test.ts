import type { ProductRow } from "../../src/lib/db-rows.js";
import { fixtureWrite, fixtureWriteRow, fixtureCount, requireRow } from "../sql-fixtures.js";
import { closePool } from "../../src/lib/pg-pool.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { clearOrderRateLimit } from "../../src/modules/orders/order-rate-limit";
import { resetDatabase, seededProduct, validOrder } from "../helpers";

// Migration 9c (owner's decision, 2026-11-18): every product at the demo price of 99 QAR goes to 0 QAR, published or
// not, nothing unpublished, other prices untouched. A published plant at 0 QAR is shown but cannot be ordered.
const migration = readFileSync(fileURLToPath(new URL("../../prisma/postgresql/migrations/9c_unset_demo_prices/migration.sql", import.meta.url)), "utf8");

describe("demo prices set to 0 (migration 9c)", () => {
  afterAll(() => closePool());

  it("sets every 99 QAR product to 0, keeps them published, leaves other prices alone, and 0 QAR plants cannot be ordered", async () => {
    await fixtureWrite("DELETE FROM public.\"NotificationOutbox\"",[]);
    await resetDatabase();
    await clearOrderRateLimit();
    const live = await seededProduct("snake-plant");
    const draft = await seededProduct("peace-lily");
    const priced = await seededProduct("aloe-vera");
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"priceQar\"=$1,\"compareAtPriceQar\"=$2,\"published\"=$3,\"updatedAt\"=$4 WHERE \"id\" IS NOT DISTINCT FROM $5 RETURNING *",[99,150,true,new Date(),live.id]);
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"priceQar\"=$1,\"published\"=$2,\"updatedAt\"=$3 WHERE \"id\" IS NOT DISTINCT FROM $4 RETURNING *",[99,false,new Date(),draft.id]);
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"priceQar\"=$1,\"published\"=$2,\"updatedAt\"=$3 WHERE \"id\" IS NOT DISTINCT FROM $4 RETURNING *",[100,true,new Date(),priced.id]);
    const before = await fixtureCount("SELECT count(*) FROM public.\"Product\" WHERE \"priceQar\" IS NOT DISTINCT FROM $1",[99]);

    await fixtureWrite(migration.split("\n").filter((line: string) => !line.startsWith("--")).join("\n"));

    expect(before).toBe(2);
    expect(await fixtureCount("SELECT count(*) FROM public.\"Product\" WHERE \"priceQar\" IS NOT DISTINCT FROM $1",[99])).toBe(0);
    expect(await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[live.id])).toMatchObject({ priceQar: 0, compareAtPriceQar: null, published: true });
    expect(await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[draft.id])).toMatchObject({ priceQar: 0, published: false });
    expect(await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[priced.id])).toMatchObject({ priceQar: 100, published: true });

    const shown = await request(createApp()).get(`/api/v1/products/${live.slug}`);
    expect(shown.status).toBe(200);
    expect(shown.body).toMatchObject({ priceQar: 0, compareAtPriceQar: null });
    const order = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `pg-${crypto.randomUUID()}`)
      .send(validOrder({ items: [{ productId: live.id, quantity: 1 }] }));
    expect(order.status).toBe(400);
    expect(await fixtureCount("SELECT count(*) FROM public.\"Order\"",[])).toBe(0);
  });
});
