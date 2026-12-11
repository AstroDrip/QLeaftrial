import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { prisma } from "../src/lib/prisma";
import { loggedInAgent, resetDatabase, seededProduct, validOrder } from "./helpers";

describe("reseller order lifecycle", () => {
  beforeEach(resetDatabase);
  afterAll(() => prisma.$disconnect());

  it("creates and completes an order without an inventory model or quantity", async () => {
    const product = await seededProduct("house-plant");
    const key = crypto.randomUUID();
    const placed = await request(createApp())
      .post("/api/v1/orders")
      .set("Idempotency-Key", key)
      .send(validOrder({
        items: [{ productId: product.id, quantity: 5, unitPriceQar: 1 }],
      }))
      .expect(201);

    expect(placed.body.status).toBe("PENDING");
    expect(placed.body.items[0]).toMatchObject({
      productId: product.id,
      productName: product.name,
      unitPriceQar: product.priceQar,
      quantity: 5,
    });

    expect(placed.body.items[0]).not.toHaveProperty("sku");
    expect(await prisma.orderItem.findFirstOrThrow({ where: { orderId: placed.body.id } })).toMatchObject({ sku: product.sku, quantity: 5, unitPriceQar: product.priceQar });
    expect(placed.body.deliveryChargePending).toBe(true);

    const replay = await request(createApp())
      .post("/api/v1/orders")
      .set("Idempotency-Key", key)
      .send(validOrder({
        items: [{ productId: product.id, quantity: 5, unitPriceQar: 1 }],
      }))
      .expect(200);
    expect(replay.headers["idempotent-replayed"]).toBe("true");
    expect(await prisma.order.count()).toBe(1);

    const agent = await loggedInAgent();
    const path = `/api/v1/admin/orders/${placed.body.id}`;
    await agent.patch(`${path}/status`).send({ status: "CONFIRMED" }).expect(200);
    await agent.patch(`${path}/status`).send({ status: "DELIVERED" }).expect(200);
    await agent.patch(`${path}/status`).send({ status: "DELIVERED" }).expect(200);
  });

  it("declines and restores a pending order without inventing stock", async () => {
    const product = await seededProduct("house-plant");
    const placed = await request(createApp())
      .post("/api/v1/orders")
      .set("Idempotency-Key", crypto.randomUUID())
      .send(validOrder({ items: [{ productId: product.id, quantity: 2 }] }))
      .expect(201);
    const agent = await loggedInAgent();
    const path = `/api/v1/admin/orders/${placed.body.id}`;

    await agent.patch(`${path}/status`).send({ status: "CANCELLED" }).expect(200);
    await agent.post(`${path}/restore`).expect(200);
    const restored = await prisma.order.findUniqueOrThrow({
      where: { id: placed.body.id },
      include: { items: true },
    });
    expect(restored.status).toBe("PENDING");
    expect(restored.items[0].quantity).toBe(2);
  });

  it("restores a paid declined order only with explicit funds-held confirmation, retaining payment and preventing deletion", async () => {
    const product = await seededProduct("house-plant");
    const placed = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", crypto.randomUUID())
      .send(validOrder({ items: [{ productId: product.id, quantity: 2 }] })).expect(201);
    const admin = await loggedInAgent();
    const path = `/api/v1/admin/orders/${placed.body.id}`;
    await admin.patch(`${path}/delivery-fee`).send({ deliveryFeeQar: 10 }).expect(200);
    await admin.patch(`${path}/status`).send({ status: "CONFIRMED" }).expect(200);
    await admin.patch(`${path}/payment`).send({ paymentStatus: "PAID" }).expect(200);
    await admin.patch(`${path}/status`).send({ status: "CANCELLED" }).expect(200);
    const declined = await prisma.order.findUniqueOrThrow({ where: { id: placed.body.id }, include: { items: true } });
    expect(declined.refundRequiredAt).not.toBeNull();
    await admin.post(`${path}/restore`).expect(409);
    await admin.delete(path).expect(409);
    await admin.post(`${path}/restore`).send({ keepPayment: true }).expect(200);
    const restored = await prisma.order.findUniqueOrThrow({ where: { id: placed.body.id }, include: { items: true } });
    expect(restored).toMatchObject({ status: "PENDING", paymentStatus: "PAID", paymentVerifiedAt: declined.paymentVerifiedAt, paymentVerifiedBy: declined.paymentVerifiedBy, transactionReference: declined.transactionReference, refundRequiredAt: null, deliveryFeeQar: declined.deliveryFeeQar, subtotalQar: declined.subtotalQar });
    expect(restored.items).toEqual(declined.items);
    const audit = await prisma.adminAuditLog.findMany({ where: { orderId: restored.id, action: "order.status" } });
    expect(audit.map(row => JSON.parse(row.detail))).toContainEqual(expect.objectContaining({ restored: true, paymentRetained: true, refundFollowUp: "WITHDRAWN_ORDER_RESTORED" }));
    await admin.patch(`${path}/status`).send({ status: "CONFIRMED" }).expect(200);
    await admin.patch(`${path}/status`).send({ status: "PENDING" }).expect(200);
    await admin.patch(`${path}/status`).send({ status: "CANCELLED" }).expect(200);
    await admin.delete(path).expect(409);
  });

  it("rejects non-Qatar and overlong new phone numbers without creating orders", async () => {
    const product = await seededProduct("house-plant");
    for (const phone of ["+91 9876543210", "+974 5555 12345", "5555123"]) {
      await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", crypto.randomUUID())
        .send(validOrder({ phone, items: [{ productId: product.id, quantity: 1 }] })).expect(400);
    }
    expect(await prisma.order.count()).toBe(0);
    await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", crypto.randomUUID())
      .send(validOrder({ phone: "+97455551234", items: [{ productId: product.id, quantity: 1 }] })).expect(201);
  });

  it("rejects unpublished and zero-priced products", async () => {
    const unpublished = await seededProduct("house-plant");
    await prisma.product.update({ where: { id: unpublished.id }, data: { published: false } });
    await request(createApp())
      .post("/api/v1/orders")
      .set("Idempotency-Key", crypto.randomUUID())
      .send(validOrder({ items: [{ productId: unpublished.id, quantity: 1 }] }))
      .expect(400);

    const unpriced = await seededProduct("snake-plant");
    await prisma.product.update({ where: { id: unpriced.id }, data: { priceQar: 0, published: true } });
    await request(createApp())
      .post("/api/v1/orders")
      .set("Idempotency-Key", crypto.randomUUID())
      .send(validOrder({ items: [{ productId: unpriced.id, quantity: 1 }] }))
      .expect(400);
  });
});
