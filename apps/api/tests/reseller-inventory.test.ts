import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { prisma } from "../src/lib/prisma";
import { inventoryFor, loggedInAgent, resetDatabase, seededProduct, validOrder } from "./helpers";

describe("reseller inventory lifecycle", () => {
  beforeEach(resetDatabase);
  afterAll(() => prisma.$disconnect());

  it("keeps partial receipts reserved and records repeated delivery only once", async () => {
    const product = await seededProduct("house-plant");
    await prisma.inventory.update({ where: { productId: product.id }, data: { quantity: 2 } });
    const { body: order } = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", crypto.randomUUID())
      .send(validOrder({ items: [{ productId: product.id, quantity: 5 }] })).expect(201);
    const agent = await loggedInAgent();
    const path = `/api/v1/admin/orders/${order.id}`;
    const accepted = await agent.patch(`${path}/status`).send({ status: "CONFIRMED" }).expect(200);
    const itemId = accepted.body.items[0].id;
    const receipt = { itemId, receiptId: crypto.randomUUID(), receivedQuantity: 1 };
    const partial = await agent.post(`${path}/allocate-stock`).send(receipt).expect(200);
    expect(partial.body.items[0]).toMatchObject({ reservedQuantity: 3, fulfilledQuantity: 0, shortageQuantity: 2 });
    await agent.post(`${path}/allocate-stock`).send(receipt).expect(200);
    await agent.patch(`${path}/status`).send({ status: "DELIVERED" }).expect(409);
    const unchanged = await agent.get(path).expect(200);
    expect(unchanged.body.status).toBe("CONFIRMED");
    expect(unchanged.body.items[0]).toMatchObject({ reservedQuantity: 3, fulfilledQuantity: 0 });
    await agent.post(`${path}/allocate-stock`).send({ itemId, receiptId: crypto.randomUUID(), receivedQuantity: 2 }).expect(200);
    await agent.patch(`${path}/status`).send({ status: "DELIVERED" }).expect(200);
    const replay = await agent.patch(`${path}/status`).send({ status: "DELIVERED" }).expect(200);
    expect(replay.body.items[0]).toMatchObject({ reservedQuantity: 0, fulfilledQuantity: 5, shortageQuantity: 0 });
    expect((await inventoryFor(product.id)).quantity).toBe(0);
    const movements = await prisma.inventoryMovement.findMany({ where: { orderId: order.id } });
    expect(movements.filter((movement) => movement.kind === "RECEIPT")).toHaveLength(2);
    expect(movements.filter((movement) => movement.kind === "FULFILMENT")).toHaveLength(1);
  });

  it("records zero stock at checkout and allocates a delivery only once", async () => {
    const product = await seededProduct("house-plant");
    await prisma.inventory.update({ where: { productId: product.id }, data: { quantity: 0 } });
    const { body: order } = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", crypto.randomUUID())
      .send(validOrder({ items: [{ productId: product.id, quantity: 5 }] })).expect(201);
    expect((await inventoryFor(product.id)).quantity).toBe(0);
    const agent = await loggedInAgent();
    const path = `/api/v1/admin/orders/${order.id}`;
    const pending = await agent.get(path).expect(200);
    expect(pending.body.items[0]).toMatchObject({ availableQuantity: 0, reservedQuantity: 0, shortageQuantity: 5 });
    const accepted = await agent.patch(`${path}/status`).send({ status: "CONFIRMED" }).expect(200);
    const item = accepted.body.items[0];
    expect(item).toMatchObject({ reservedQuantity: 0, shortageQuantity: 5 });
    const blocked = await agent.patch(`${path}/status`).send({ status: "OUT_FOR_DELIVERY" }).expect(409);
    expect(blocked.body.error.code).toBe("FULFILMENT_SHORTAGE");
    const receipt = { itemId: item.id, receiptId: crypto.randomUUID(), receivedQuantity: 5, reason: "Fixture receipt" };
    const allocated = await agent.post(`${path}/allocate-stock`).send(receipt).expect(200);
    expect(allocated.body.items[0]).toMatchObject({ reservedQuantity: 5, shortageQuantity: 0 });
    await agent.post(`${path}/allocate-stock`).send(receipt).expect(200);
    expect((await inventoryFor(product.id)).quantity).toBe(0);
    await agent.patch(`${path}/status`).send({ status: "OUT_FOR_DELIVERY" }).expect(200);
    const delivered = await agent.patch(`${path}/status`).send({ status: "DELIVERED" }).expect(200);
    expect(delivered.body.items[0]).toMatchObject({ reservedQuantity: 0, fulfilledQuantity: 5, shortageQuantity: 0 });
    const movements = await prisma.inventoryMovement.findMany({ where: { orderId: order.id } });
    expect(movements.map((movement) => movement.kind).sort()).toEqual(["FULFILMENT", "RECEIPT", "RESERVATION"]);
  });

  it("returns actual reservations once, can restore Pending, and only clears eligible declined records", async () => {
    const product = await seededProduct("house-plant");
    await prisma.inventory.update({ where: { productId: product.id }, data: { quantity: 2 } });
    const place = () => request(createApp()).post("/api/v1/orders").set("Idempotency-Key", crypto.randomUUID())
      .send(validOrder({ items: [{ productId: product.id, quantity: 5 }] })).expect(201);
    const { body: order } = await place();
    const agent = await loggedInAgent();
    const path = `/api/v1/admin/orders/${order.id}`;
    const status = (value: string) => agent.patch(`${path}/status`).send({ status: value }).expect(200);
    const accepted = await status("CONFIRMED");
    expect(accepted.body.items[0]).toMatchObject({ reservedQuantity: 2, shortageQuantity: 3 });
    await status("CANCELLED");
    await status("CANCELLED");
    expect((await inventoryFor(product.id)).quantity).toBe(2);
    const restored = await agent.post(`${path}/restore`).expect(200);
    expect(restored.body).toMatchObject({ status: "PENDING", orderNumber: order.orderNumber });
    expect(restored.body.items[0]).toMatchObject({ reservedQuantity: 0, shortageQuantity: 3 });
    await status("CANCELLED");

    const { body: paid } = await place();
    await prisma.order.update({ where: { id: paid.id }, data: { status: "CANCELLED", paymentStatus: "PAID", refundRequiredAt: new Date() } });
    const count = await agent.get("/api/v1/admin/orders/clear-count?tab=CANCELLED").expect(200);
    expect(count.body.count).toBe(1);
    await agent.post("/api/v1/admin/orders/clear-tab").send({ tab: "CANCELLED", expectedCount: 2 }).expect(409);
    const clear = await agent.post("/api/v1/admin/orders/clear-tab").send({ tab: "CANCELLED", expectedCount: 1 }).expect(200);
    expect(clear.body.deleted).toBe(1);
    expect(await prisma.order.findUnique({ where: { id: order.id } })).toBeNull();
    expect(await prisma.order.findUnique({ where: { id: paid.id } })).not.toBeNull();
    expect(await prisma.adminAuditLog.count({ where: { orderId: order.id, action: "order.delete" } })).toBe(1);
  });
});
