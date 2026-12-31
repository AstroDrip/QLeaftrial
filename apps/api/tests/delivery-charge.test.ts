import type { ProductRow, OrderRow } from "../src/lib/db-rows.js";
import { fixtureWriteRow, requireRow } from "./sql-fixtures.js";
import { closePool } from "../src/lib/pg-pool.js";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { deliveryChargeToConfirm } from "../src/lib/delivery";
import { loggedInAgent, resetDatabase, seededProduct, validOrder } from "./helpers";

describe("free delivery threshold and owner-confirmed lower charges", () => {
  beforeEach(resetDatabase);
  afterAll(() => closePool());

  it("requires confirmation below QAR 150 and is free at the inclusive threshold", () => {
    for (const subtotal of [0, 100, 149, 149.99]) expect(deliveryChargeToConfirm(subtotal)).toBe(true);
    for (const subtotal of [150, 150.01, 151, 500]) expect(deliveryChargeToConfirm(subtotal)).toBe(false);
  });

  async function orderAt(priceQar: number, quantity = 1) {
    const product = await seededProduct("house-plant");
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"priceQar\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[priceQar,new Date(),product.id]);
    return request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ items: [{ productId: product.id, quantity }] }));
  }

  it("flags the order from the server's own prices, without inventing a fee", async () => {
    const below = await orderAt(149);
    expect(below.status).toBe(201);
    expect(below.body).toMatchObject({ subtotalQar: 149, deliveryFeeQar: 0, deliveryChargePending: true });

    const at = await orderAt(150);
    expect(at.body).toMatchObject({ subtotalQar: 150, deliveryFeeQar: 0, deliveryChargePending: false });

    const above = await orderAt(151);
    expect(above.body).toMatchObject({ subtotalQar: 151, deliveryFeeQar: 0, deliveryChargePending: false });
  });

  it("ignores a delivery fee or flag sent by the browser", async () => {
    const product = await seededProduct("house-plant");
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"priceQar\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[100,new Date(),product.id]);
    const response = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send({ ...validOrder({ items: [{ productId: product.id, quantity: 1 }] }), deliveryFeeQar: 0 });
    expect(response.body).toMatchObject({ deliveryFeeQar: 0, deliveryChargePending: true });
    const forged = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send({ ...validOrder({ items: [{ productId: product.id, quantity: 1 }] }), deliveryChargePending: false });
    expect(forged.status).toBe(400);
  });

  it("lets an admin confirm the charge, which then counts in the order total", async () => {
    const placed = await orderAt(120);
    const agent = await loggedInAgent();
    const listed = await agent.get("/api/v1/admin/orders").expect(200);
    expect(listed.body.items.find((order: { id: string }) => order.id === placed.body.id)).toMatchObject({ deliveryChargePending: true });

    expect((await request(createApp()).patch(`/api/v1/admin/orders/${placed.body.id}/delivery-fee`).send({ deliveryFeeQar: 15 })).status).toBe(401);
    expect((await agent.patch(`/api/v1/admin/orders/${placed.body.id}/delivery-fee`).send({ deliveryFeeQar: 12.5 })).status).toBe(400);
    expect((await agent.patch(`/api/v1/admin/orders/${placed.body.id}/delivery-fee`).send({ deliveryFeeQar: -1 })).status).toBe(400);

    const confirmed = await agent.patch(`/api/v1/admin/orders/${placed.body.id}/delivery-fee`).send({ deliveryFeeQar: 15 }).expect(200);
    expect(confirmed.body).toMatchObject({ deliveryFeeQar: 15, deliveryChargePending: false, deliveryFeeConfirmedAt: expect.any(String) });
    const stored = await requireRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[placed.body.id]);
    expect(stored.subtotalQar + stored.deliveryFeeQar).toBe(135);
  });

  it("does not allow a positive delivery fee once the server subtotal reaches QAR 150", async () => {
    const placed = await orderAt(150);
    expect(placed.body.deliveryChargePending).toBe(false);
    const admin = await loggedInAgent();
    const response = await admin.patch(`/api/v1/admin/orders/${placed.body.id}/delivery-fee`).send({ deliveryFeeQar: 15 });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("FREE_DELIVERY_APPLIES");
  });

  it("re-checks the rule when an unconfirmed order is edited, and keeps a confirmed charge below threshold", async () => {
    const placed = await orderAt(80, 2);
    expect(placed.body).toMatchObject({ subtotalQar: 160, deliveryChargePending: false });
    const agent = await loggedInAgent();
    // Order-line ids are not sent to the customer; the admin list has them.
    const lineOf = async (orderId: string) => (await agent.get("/api/v1/admin/orders").expect(200)).body.items.find((item: { id: string }) => item.id === orderId).items[0];
    const line = await lineOf(placed.body.id);
    const edited = await agent.post(`/api/v1/admin/orders/${placed.body.id}/accept-edited`)
      .send({ items: [{ orderItemId: line.id, included: true, productId: line.productId, quantity: 1 }] }).expect(200);
    expect(edited.body).toMatchObject({ subtotalQar: 80, deliveryChargePending: true });

    const second = await orderAt(60);
    await agent.patch(`/api/v1/admin/orders/${second.body.id}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
    const secondLine = await lineOf(second.body.id);
    const kept = await agent.post(`/api/v1/admin/orders/${second.body.id}/accept-edited`)
      .send({ items: [{ orderItemId: secondLine.id, included: true, productId: secondLine.productId, quantity: 1 }] }).expect(200);
    expect(kept.body).toMatchObject({ deliveryFeeQar: 0, deliveryChargePending: false });
  });

  it("waives a previously confirmed fee when an edited subtotal crosses QAR 150", async () => {
    const placed = await orderAt(80);
    const admin = await loggedInAgent();
    await admin.patch(`/api/v1/admin/orders/${placed.body.id}/delivery-fee`).send({ deliveryFeeQar: 15 }).expect(200);
    const line = (await admin.get("/api/v1/admin/orders")).body.items.find((item: { id: string }) => item.id === placed.body.id).items[0];
    const edited = await admin.post(`/api/v1/admin/orders/${placed.body.id}/accept-edited`)
      .send({ items: [{ orderItemId: line.id, included: true, productId: line.productId, quantity: 2 }] }).expect(200);
    expect(edited.body).toMatchObject({ subtotalQar: 160, deliveryFeeQar: 0, deliveryChargePending: false, deliveryFeeConfirmedAt: null });
  });
});
