import type { ProductRow, OrderRow } from "../../src/lib/db-rows.js";
import { fixtureWriteRow, requireRow } from "../sql-fixtures.js";
import { closePool } from "../../src/lib/pg-pool.js";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { clearOrderRateLimit } from "../../src/modules/orders/order-rate-limit";
import { settleBackgroundWork } from "../../src/lib/after-response";
import { loggedInAgent, resetDatabase, seededProduct, validOrder } from "../helpers";

// The paged admin lists on a real PostgreSQL: case-insensitive search ("mode: insensitive"), grouped counts and sums.

describe("paged admin lists on PostgreSQL", () => {
  beforeEach(async () => {
    await settleBackgroundWork();
    await resetDatabase();
    await clearOrderRateLimit();
  });
  afterAll(async () => {
    await settleBackgroundWork();
    await closePool();
  });

  it("matches whitespace-only Arabic fields in new and legacy views", async () => {
    const product = await seededProduct("snake-plant");
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"nameAr\"=$1,\"descriptionAr\"=$2,\"updatedAt\"=$3 WHERE \"id\" IS NOT DISTINCT FROM $4 RETURNING *",[" \t ","نص عربي",new Date(),product.id]);
    const agent = await loggedInAgent();
    const current = await agent.get("/api/v1/admin/products?page=1&arabic=missing-name&q=snake-plant");
    expect(current.status).toBe(200);
    expect(current.body.items.map((item: { id: string }) => item.id)).toContain(product.id);
    const legacy = await agent.get("/api/v1/admin/products?page=1&view=missing-arabic&q=snake-plant");
    expect(legacy.body.items.map((item: { id: string }) => item.id)).toContain(product.id);
  });

  it("searches without regard to case, counts tabs and adds up invoices", async () => {
    const product = await seededProduct("snake-plant");
    const app = createApp();
    const ids: string[] = [];
    for (const name of ["Mariam Saleh", "Omar Khalid"]) {
      const response = await request(app).post("/api/v1/orders").set("Idempotency-Key", `pg-${crypto.randomUUID()}`)
        .send(validOrder({ customerName: name, items: [{ productId: product.id, quantity: 1 }] }));
      expect(response.status).toBe(201);
      ids.push(response.body.id);
    }
    const agent = await loggedInAgent();
    // Use the real status and payment routes so the paid fixture has a confirmed delivery charge and audit record.
    await agent.patch(`/api/v1/admin/orders/${ids[1]}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
    await agent.patch(`/api/v1/admin/orders/${ids[1]}/status`).send({ status: "CONFIRMED" }).expect(200);
    await agent.patch(`/api/v1/admin/orders/${ids[1]}/payment`).send({ paymentStatus: "PAID" }).expect(200);

    const orders = await agent.get("/api/v1/admin/orders?page=1&tab=PENDING&q=MARIAM");
    expect(orders.status).toBe(200);
    expect(orders.body.items.map((order: { id: string }) => order.id)).toEqual([ids[0]]);
    expect(orders.body.counts).toEqual({ PENDING: 1, CONFIRMED: 0, CANCELLED: 0, DELIVERED: 0 });
    const all = await agent.get("/api/v1/admin/orders?page=1&tab=CONFIRMED");
    expect(all.status).toBe(200);
    expect(all.body.items.map((order: { id: string }) => order.id)).toEqual([ids[1]]);
    expect(all.body.counts).toEqual({ PENDING: 1, CONFIRMED: 1, CANCELLED: 0, DELIVERED: 0 });

    const products = await agent.get(`/api/v1/admin/products?page=1&q=${encodeURIComponent(product.name.toUpperCase())}`);
    expect(products.body.items.map((item: { id: string }) => item.id)).toContain(product.id);

    const invoices = await agent.get("/api/v1/admin/invoices?page=1");
    const subtotal = (await requireRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[ids[0]])).subtotalQar;
    expect(invoices.body.totals).toEqual({ count: 2, totalQar: subtotal * 2, paidQar: subtotal, unpaidQar: subtotal });
  });
});
