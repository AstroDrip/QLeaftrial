import type { ProductRow, OrderRow } from "../src/lib/db-rows.js";
import { fixtureWriteRow, requireRow } from "./sql-fixtures.js";
import { closePool } from "../src/lib/pg-pool.js";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { deliveryFeeNeedsConfirmation, newOrderRequiresDeliveryFeeConfirmation } from "../src/lib/delivery";
import { loggedInAgent, resetDatabase, seededProduct, validOrder } from "./helpers";

describe("owner-confirmed delivery charges", () => {
  beforeEach(resetDatabase);
  afterAll(() => closePool());

  it("requires owner confirmation at every merchandise subtotal", () => {
    for (const subtotal of [0, 40, 149, 150, 151, 500]) {
      expect(newOrderRequiresDeliveryFeeConfirmation(subtotal)).toBe(true);
    }
    expect(deliveryFeeNeedsConfirmation({ deliveryChargePending: false, deliveryFeeConfirmedAt: null })).toBe(true);
    expect(deliveryFeeNeedsConfirmation({ deliveryChargePending: false, deliveryFeeConfirmedAt: new Date() })).toBe(false);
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
    expect(at.body).toMatchObject({ subtotalQar: 150, deliveryFeeQar: 0, deliveryChargePending: true });

    const above = await orderAt(151);
    expect(above.body).toMatchObject({ subtotalQar: 151, deliveryFeeQar: 0, deliveryChargePending: true });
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

  it("allows the owner to confirm a positive charge at any merchandise subtotal", async () => {
    const placed = await orderAt(150);
    expect(placed.body.deliveryChargePending).toBe(true);
    const admin = await loggedInAgent();
    const confirmed = await admin.patch(`/api/v1/admin/orders/${placed.body.id}/delivery-fee`).send({ deliveryFeeQar: 15 }).expect(200);
    expect(confirmed.body).toMatchObject({ deliveryFeeQar: 15, deliveryChargePending: false, deliveryFeeConfirmedAt: expect.any(String) });
  });

  it("keeps unconfirmed fees pending after edits and preserves an explicitly confirmed zero fee", async () => {
    const placed = await orderAt(80, 2);
    expect(placed.body).toMatchObject({ subtotalQar: 160, deliveryChargePending: true });
    const agent = await loggedInAgent();
    // Order-line ids are not sent to the customer; the admin list has them.
    const lineOf = async (orderId: string) => (await agent.get("/api/v1/admin/orders").expect(200)).body.items.find((item: { id: string }) => item.id === orderId).items[0];
    const line = await lineOf(placed.body.id);
    const edited = await agent.post(`/api/v1/admin/orders/${placed.body.id}/accept-edited`)
      .send({ items: [{ orderItemId: line.id, included: true, productId: line.productId, quantity: 1 }] }).expect(200);
    expect(edited.body).toMatchObject({ subtotalQar: 80, deliveryChargePending: true });

    const second = await orderAt(60);
    const zeroConfirmed = await agent.patch(`/api/v1/admin/orders/${second.body.id}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
    const secondLine = await lineOf(second.body.id);
    const kept = await agent.post(`/api/v1/admin/orders/${second.body.id}/accept-edited`)
      .send({ items: [{ orderItemId: secondLine.id, included: true, productId: secondLine.productId, quantity: 1 }] }).expect(200);
    expect(kept.body).toMatchObject({ deliveryFeeQar: 0, deliveryChargePending: false, deliveryFeeConfirmedAt: zeroConfirmed.body.deliveryFeeConfirmedAt });
  });

  it("preserves a previously confirmed positive fee when the merchandise subtotal changes", async () => {
    const placed = await orderAt(80);
    const admin = await loggedInAgent();
    const confirmed = await admin.patch(`/api/v1/admin/orders/${placed.body.id}/delivery-fee`).send({ deliveryFeeQar: 15 }).expect(200);
    const line = (await admin.get("/api/v1/admin/orders")).body.items.find((item: { id: string }) => item.id === placed.body.id).items[0];
    const edited = await admin.post(`/api/v1/admin/orders/${placed.body.id}/accept-edited`)
      .send({ items: [{ orderItemId: line.id, included: true, productId: line.productId, quantity: 2 }] }).expect(200);
    expect(edited.body).toMatchObject({ subtotalQar: 160, deliveryFeeQar: 15, deliveryChargePending: false, deliveryFeeConfirmedAt: confirmed.body.deliveryFeeConfirmedAt });
  });

  it("blocks payment and delivery for a legacy false flag without a confirmation timestamp", async () => {
    const placed = await orderAt(120);
    const admin = await loggedInAgent();
    await admin.patch(`/api/v1/admin/orders/${placed.body.id}/status`).send({ status: "CONFIRMED" }).expect(200);
    await fixtureWriteRow<OrderRow>(
      `UPDATE public."Order" SET "deliveryChargePending"=$1,"deliveryFeeConfirmedAt"=$2,"updatedAt"=$3 WHERE "id" IS NOT DISTINCT FROM $4 RETURNING *`,
      [false, null, new Date(), placed.body.id],
    );
    const payment = await admin.patch(`/api/v1/admin/orders/${placed.body.id}/payment`).send({ paymentStatus: "PAID" });
    expect(payment.status).toBe(409);
    expect(payment.body.error.code).toBe("DELIVERY_CHARGE_PENDING");
    const delivery = await admin.patch(`/api/v1/admin/orders/${placed.body.id}/status`).send({ status: "DELIVERED" });
    expect(delivery.status).toBe(409);
    expect(delivery.body.error.code).toBe("DELIVERY_CHARGE_PENDING");
    const confirmed = await admin.patch(`/api/v1/admin/orders/${placed.body.id}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
    expect(confirmed.body).toMatchObject({ deliveryFeeQar: 0, deliveryChargePending: false, deliveryFeeConfirmedAt: expect.any(String) });
    await admin.patch(`/api/v1/admin/orders/${placed.body.id}/payment`).send({ paymentStatus: "PAID" }).expect(200);
    await admin.patch(`/api/v1/admin/orders/${placed.body.id}/status`).send({ status: "DELIVERED" }).expect(200);
  });
});
