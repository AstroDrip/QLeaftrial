import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { prisma } from "../src/lib/prisma";
import { loggedInAgent, resetDatabase, seededProduct, validOrder } from "./helpers";
import { TEST_DATABASE_URL } from "./test-database-path";

// Fake orders end to end, against the isolated SQLite test database only (QLEAVES_SQLITE_URL / test.db,
// see tests/use-test-database.ts). Every step is checked in the database, not just in the API answer.
// No payment, email, WhatsApp or courier service is ever called: none is wired to order creation, and the
// Google Sheet mirror is off unless its credentials are configured.

describe("fake orders, from the catalogue to delivery", () => {
  beforeEach(resetDatabase);
  afterAll(() => prisma.$disconnect());

  it("runs a whole order: browse, order two products, accept, take payment, deliver", async () => {
    // The test database really is the isolated one.
    expect(process.env.QLEAVES_DATABASE_PROVIDER).toBe("sqlite");
    expect(process.env.QLEAVES_SQLITE_URL).toBe(TEST_DATABASE_URL);
    expect(process.env.DATABASE_URL).toBe("");
    expect(process.env.DIRECT_URL).toBe("");

    const a = await seededProduct("snake-plant");
    const b = await prisma.product.findUniqueOrThrow({ where: { slug: "aloe-vera" } });
    const app = createApp();

    const listing = await request(app).get("/api/v1/products?page=1");
    expect(listing.body.items.map((item: { id: string }) => item.id)).toEqual(expect.arrayContaining([a.id, b.id]));

    const placed = await request(app).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).set("Idempotency-Key", "journey-order-0001").send(validOrder({
      paymentMethod: "COD",
      items: [{ productId: a.id, quantity: 2 }, { productId: b.id, quantity: 1 }, { productId: a.id, quantity: 1 }],
    }));
    expect(placed.status).toBe(201);

    // Persisted exactly once, with server prices, merged quantities and snapshots.
    const order = await prisma.order.findUniqueOrThrow({ where: { id: placed.body.id }, include: { items: true } });
    expect(await prisma.order.count()).toBe(1);
    expect(order).toMatchObject({ status: "PENDING", paymentStatus: "PENDING", paymentMethod: "COD", deliveryFeeQar: 0, area: "Doha" });
    expect(order.subtotalQar).toBe(a.priceQar * 3 + b.priceQar);
    const lineA = order.items.find((item) => item.productId === a.id)!;
    expect(lineA).toMatchObject({ quantity: 3, unitPriceQar: a.priceQar, productName: a.name, sku: a.sku });
    expect(order.items).toHaveLength(2);
    expect(order.deliveryChargePending).toBe(true);
    expect(order.items.find((item) => item.productId === b.id)).toMatchObject({ quantity: 1, unitPriceQar: b.priceQar });

    // A later price change never rewrites the order.
    await prisma.product.update({ where: { id: a.id }, data: { priceQar: a.priceQar + 100 } });
    expect((await prisma.orderItem.findUniqueOrThrow({ where: { id: lineA.id } })).unitPriceQar).toBe(a.priceQar);

    const admin = await loggedInAgent();
    expect((await admin.patch(`/api/v1/admin/orders/${order.id}/status`).send({ status: "accepted" })).body.status).toBe("CONFIRMED");
    await admin.patch(`/api/v1/admin/orders/${order.id}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
    expect((await admin.patch(`/api/v1/admin/orders/${order.id}/payment`).send({ paymentStatus: "PAID" })).status).toBe(200);
    expect((await admin.patch(`/api/v1/admin/orders/${order.id}/status`).send({ status: "completed" })).body.status).toBe("DELIVERED");

    const final = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(final).toMatchObject({ status: "DELIVERED", paymentStatus: "PAID" });
    // Delivery does not change the originally recorded order lines or prices.
    expect(await prisma.orderItem.findUniqueOrThrow({ where: { id: lineA.id } })).toEqual(lineA);
    const reopened = await admin.patch(`/api/v1/admin/orders/${order.id}/status`).send({ status: "pending" }).expect(200);
    expect(reopened.body).toMatchObject({ status: "PENDING", paymentStatus: "PAID" });
    expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
      status: "PENDING", paymentStatus: "PAID", paymentVerifiedAt: final.paymentVerifiedAt
    });
    expect(await prisma.orderItem.findUniqueOrThrow({ where: { id: lineA.id } })).toEqual(lineA);
    expect(await prisma.orderItem.count({ where: { orderId: { not: order.id } } })).toBe(0);
  });

  it("rejects unsupported payment states without changing order lines, then accepts an authorized payment", async () => {
    const product = await seededProduct("snake-plant");
    // Price is independent of the owner-confirmed delivery charge.
    await prisma.product.update({ where: { id: product.id }, data: { priceQar: 150 } });
    const placed = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ paymentMethod: "COD", items: [{ productId: product.id, quantity: 1 }] }));
    const admin = await loggedInAgent();

    await admin.patch(`/api/v1/admin/orders/${placed.body.id}/payment`).send({ paymentStatus: "FAILED" }).expect(400);
    expect(await prisma.order.findUniqueOrThrow({ where: { id: placed.body.id } })).toMatchObject({ paymentStatus: "PENDING", status: "PENDING" });
    expect(await prisma.orderItem.findMany({ where: { orderId: placed.body.id } })).toMatchObject([{ productId: product.id, quantity: 1, unitPriceQar: 150 }]);

    await admin.patch(`/api/v1/admin/orders/${placed.body.id}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
    await admin.patch(`/api/v1/admin/orders/${placed.body.id}/payment`).send({ paymentStatus: "PAID" }).expect(200);
    expect(await prisma.order.findUniqueOrThrow({ where: { id: placed.body.id } })).toMatchObject({ paymentStatus: "PAID" });
    const invalid = await admin.patch(`/api/v1/admin/orders/${placed.body.id}/payment`).send({ paymentStatus: "REFUNDED" });
    expect(invalid.status).toBe(400);
  });

  it("declines an accepted order without changing its recorded lines on repetition", async () => {
    const product = await seededProduct("snake-plant");
    const placed = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ items: [{ productId: product.id, quantity: 2 }] }));
    const admin = await loggedInAgent();
    await admin.patch(`/api/v1/admin/orders/${placed.body.id}/status`).send({ status: "CONFIRMED" }).expect(200);
    const lines = await prisma.orderItem.findMany({ where: { orderId: placed.body.id } });
    expect(lines).toMatchObject([{ productId: product.id, quantity: 2, unitPriceQar: product.priceQar }]);

    await admin.patch(`/api/v1/admin/orders/${placed.body.id}/status`).send({ status: "declined" }).expect(200);
    const again = await admin.patch(`/api/v1/admin/orders/${placed.body.id}/status`).send({ status: "declined" });

    // Declining again is a harmless no-op: the order lines stay intact.
    expect([200, 409]).toContain(again.status);
    expect(await prisma.orderItem.findMany({ where: { orderId: placed.body.id } })).toEqual(lines);
    expect(await prisma.adminAuditLog.count({ where: { orderId: placed.body.id, action: "order.status" } })).toBe(2);
    expect(await prisma.order.findUniqueOrThrow({ where: { id: placed.body.id } })).toMatchObject({ status: "CANCELLED" });
  });

  it("refuses empty carts, zero or huge quantities, unknown areas and bad contact details, saving nothing", async () => {
    const product = await seededProduct("snake-plant");
    const app = createApp();
    const attempts = [
      validOrder({ items: [] }),
      validOrder({ items: [{ productId: product.id, quantity: 0 }] }),
      validOrder({ items: [{ productId: product.id, quantity: 101 }] }),
      validOrder({ items: [{ productId: product.id, quantity: 1.5 }] }),
      { ...validOrder({ items: [{ productId: product.id, quantity: 1 }] }), area: "The Moon" },
      { ...validOrder({ items: [{ productId: product.id, quantity: 1 }] }), email: "not-an-email" },
      { ...validOrder({ items: [{ productId: product.id, quantity: 1 }] }), phone: "1" },
      { ...validOrder({ items: [{ productId: product.id, quantity: 1 }] }), paymentMethod: "CRYPTO" },
    ];

    for (const body of attempts) {
      const response = await request(app).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(body);
      expect(response.status, JSON.stringify(body).slice(0, 80)).toBe(400);
    }
    expect(await prisma.order.count()).toBe(0);
    expect(await prisma.orderItem.count()).toBe(0);
  });

  it("accepts the delivery area in Arabic, as the Arabic checkout sends it", async () => {
    const product = await seededProduct("snake-plant");
    const response = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send({ ...validOrder({ items: [{ productId: product.id, quantity: 1 }] }), area: "الوكرة" });
    expect(response.status).toBe(201);
    expect(response.body.area).toBe("الوكرة");
  });

  it("records a multi-product basket with full quantities and server prices", async () => {
    const firstProduct = await seededProduct("snake-plant");
    const secondProduct = await prisma.product.findUniqueOrThrow({ where: { slug: "aloe-vera" } });

    const response = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({
      items: [{ productId: firstProduct.id, quantity: 2 }, { productId: secondProduct.id, quantity: 3 }],
    }));

    expect(response.status).toBe(201);
    expect(await prisma.order.count()).toBe(1);
    expect(await prisma.orderItem.count()).toBe(2);
    expect(await prisma.orderItem.findMany({ where: { orderId: response.body.id } })).toEqual(expect.arrayContaining([
      expect.objectContaining({ productId: firstProduct.id, quantity: 2, unitPriceQar: firstProduct.priceQar }),
      expect.objectContaining({ productId: secondProduct.id, quantity: 3, unitPriceQar: secondProduct.priceQar }),
    ]));
  });

  it("refuses a product unpublished while it sat in the cart", async () => {
    const product = await seededProduct("snake-plant");
    await prisma.product.update({ where: { id: product.id }, data: { published: false } });
    const response = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ items: [{ productId: product.id, quantity: 1 }] }));
    expect(response.status).toBe(400);
    expect(await prisma.order.count()).toBe(0);
  });

  it("keeps every order and payment action behind the admin login", async () => {
    const product = await seededProduct("snake-plant");
    const placed = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ items: [{ productId: product.id, quantity: 1 }] }));
    const app = createApp();

    const attempts = await Promise.all([
      request(app).get("/api/v1/admin/orders"),
      request(app).patch(`/api/v1/admin/orders/${placed.body.id}/status`).send({ status: "completed" }),
      request(app).patch(`/api/v1/admin/orders/${placed.body.id}/payment`).send({ paymentStatus: "PAID" }),
      request(app).delete(`/api/v1/admin/orders/${placed.body.id}`),
      request(app).get("/api/v1/admin/products"),
    ]);

    expect(attempts.map((response) => response.status)).toEqual([401, 401, 401, 401, 401]);
    expect(await prisma.order.findUniqueOrThrow({ where: { id: placed.body.id } })).toMatchObject({ status: "PENDING", paymentStatus: "PENDING" });
  });
});
