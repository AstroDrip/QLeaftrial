import { rows } from "../src/lib/db-query.js";
import type { ProductRow, OrderRow, OrderItemRow } from "../src/lib/db-rows.js";
import { requireRow, attachOne, withItems, fixtureCount, fixtureWriteRow } from "./sql-fixtures.js";
import { closePool } from "../src/lib/pg-pool.js";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { loggedInAgent, resetDatabase, seededProduct, validOrder } from "./helpers";
import { PG_TEST_URL } from "./pg/global-setup";

// Fake orders end to end, against the isolated PostgreSQL test database only (
// see tests/pg/use-pg-database.ts). Every step is checked in the database, not just in the API answer.
// No payment, email, WhatsApp or courier service is ever called: none is wired to order creation, and the
// Google Sheet mirror is off unless its credentials are configured.

describe("fake orders, from the catalogue to delivery", () => {
  beforeEach(resetDatabase);
  afterAll(() => closePool());

  it("runs a whole order: browse, order two products, accept, take payment, deliver", async () => {
    // The test database really is the isolated one.
    expect(process.env.QLEAVES_DATABASE_PROVIDER).toBe("postgresql");
    expect(process.env.DATABASE_URL).toBe(PG_TEST_URL);
    expect(process.env.DIRECT_URL).toBe(PG_TEST_URL);

    const a = await seededProduct("snake-plant");
    const b = await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",["aloe-vera"]);
    const app = createApp();

    const listing = await request(app).get("/api/v1/products?page=1");
    expect(listing.body.items.map((item: { id: string }) => item.id)).toEqual(expect.arrayContaining([a.id, b.id]));

    const placed = await request(app).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).set("Idempotency-Key", "journey-order-0001").send(validOrder({
      paymentMethod: "COD",
      items: [{ productId: a.id, quantity: 2 }, { productId: b.id, quantity: 1 }, { productId: a.id, quantity: 1 }],
    }));
    expect(placed.status).toBe(201);

    // Persisted exactly once, with server prices, merged quantities and snapshots.
    const order = await attachOne(requireRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[placed.body.id]),withItems);
    expect(await fixtureCount("SELECT count(*) FROM public.\"Order\"",[])).toBe(1);
    expect(order).toMatchObject({ status: "PENDING", paymentStatus: "PENDING", paymentMethod: "COD", deliveryFeeQar: 0, area: "Doha" });
    expect(order.subtotalQar).toBe(a.priceQar * 3 + b.priceQar);
    const lineA = order.items.find((item) => item.productId === a.id)!;
    expect(lineA).toMatchObject({ quantity: 3, unitPriceQar: a.priceQar, productName: a.name, sku: a.sku });
    expect(order.items).toHaveLength(2);
    expect(order.deliveryChargePending).toBe(true);
    expect(order.items.find((item) => item.productId === b.id)).toMatchObject({ quantity: 1, unitPriceQar: b.priceQar });

    // A later price change never rewrites the order.
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"priceQar\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[a.priceQar + 100,new Date(),a.id]);
    expect((await requireRow<OrderItemRow>("SELECT * FROM public.\"OrderItem\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[lineA.id])).unitPriceQar).toBe(a.priceQar);

    const admin = await loggedInAgent();
    expect((await admin.patch(`/api/v1/admin/orders/${order.id}/status`).send({ status: "accepted" })).body.status).toBe("CONFIRMED");
    const earlyPayment = await admin.patch(`/api/v1/admin/orders/${order.id}/payment`).send({ paymentStatus: "PAID" });
    expect(earlyPayment.status).toBe(409);
    expect(earlyPayment.body.error.code).toBe("DELIVERY_CHARGE_PENDING");
    const earlyDelivery = await admin.patch(`/api/v1/admin/orders/${order.id}/status`).send({ status: "completed" });
    expect(earlyDelivery.status).toBe(409);
    expect(earlyDelivery.body.error.code).toBe("DELIVERY_CHARGE_PENDING");
    await admin.patch(`/api/v1/admin/orders/${order.id}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
    expect((await admin.patch(`/api/v1/admin/orders/${order.id}/payment`).send({ paymentStatus: "PAID" })).status).toBe(200);
    expect((await admin.patch(`/api/v1/admin/orders/${order.id}/status`).send({ status: "completed" })).body.status).toBe("DELIVERED");

    const final = await requireRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[order.id]);
    expect(final).toMatchObject({ status: "DELIVERED", paymentStatus: "PAID" });
    // Delivery does not change the originally recorded order lines or prices.
    expect(await requireRow<OrderItemRow>("SELECT * FROM public.\"OrderItem\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[lineA.id])).toEqual(lineA);
    const reopened = await admin.patch(`/api/v1/admin/orders/${order.id}/status`).send({ status: "pending" }).expect(200);
    expect(reopened.body).toMatchObject({ status: "PENDING", paymentStatus: "PAID" });
    expect(await requireRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[order.id])).toMatchObject({
      status: "PENDING", paymentStatus: "PAID", paymentVerifiedAt: final.paymentVerifiedAt
    });
    expect(await requireRow<OrderItemRow>("SELECT * FROM public.\"OrderItem\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[lineA.id])).toEqual(lineA);
    expect(await fixtureCount("SELECT count(*) FROM public.\"OrderItem\" WHERE \"orderId\" IS DISTINCT FROM $1",[order.id])).toBe(0);
  });

  it("rejects unsupported payment states without changing order lines, then accepts an authorized payment", async () => {
    const product = await seededProduct("snake-plant");
    // Price is independent of the owner-confirmed delivery charge.
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"priceQar\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[150,new Date(),product.id]);
    const placed = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ paymentMethod: "COD", items: [{ productId: product.id, quantity: 1 }] }));
    const admin = await loggedInAgent();

    await admin.patch(`/api/v1/admin/orders/${placed.body.id}/payment`).send({ paymentStatus: "FAILED" }).expect(400);
    expect(await requireRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[placed.body.id])).toMatchObject({ paymentStatus: "PENDING", status: "PENDING" });
    expect(await rows<OrderItemRow>("SELECT * FROM public.\"OrderItem\" WHERE \"orderId\" IS NOT DISTINCT FROM $1",[placed.body.id])).toMatchObject([{ productId: product.id, quantity: 1, unitPriceQar: 150 }]);

    await admin.patch(`/api/v1/admin/orders/${placed.body.id}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
    await admin.patch(`/api/v1/admin/orders/${placed.body.id}/payment`).send({ paymentStatus: "PAID" }).expect(200);
    expect(await requireRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[placed.body.id])).toMatchObject({ paymentStatus: "PAID" });
    const invalid = await admin.patch(`/api/v1/admin/orders/${placed.body.id}/payment`).send({ paymentStatus: "REFUNDED" });
    expect(invalid.status).toBe(400);
  });

  it("declines an accepted order without changing its recorded lines on repetition", async () => {
    const product = await seededProduct("snake-plant");
    const placed = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ items: [{ productId: product.id, quantity: 2 }] }));
    const admin = await loggedInAgent();
    await admin.patch(`/api/v1/admin/orders/${placed.body.id}/status`).send({ status: "CONFIRMED" }).expect(200);
    const lines = await rows<OrderItemRow>("SELECT * FROM public.\"OrderItem\" WHERE \"orderId\" IS NOT DISTINCT FROM $1",[placed.body.id]);
    expect(lines).toMatchObject([{ productId: product.id, quantity: 2, unitPriceQar: product.priceQar }]);

    await admin.patch(`/api/v1/admin/orders/${placed.body.id}/status`).send({ status: "declined" }).expect(200);
    const again = await admin.patch(`/api/v1/admin/orders/${placed.body.id}/status`).send({ status: "declined" });

    // Declining again is a harmless no-op: the order lines stay intact.
    expect([200, 409]).toContain(again.status);
    expect(await rows<OrderItemRow>("SELECT * FROM public.\"OrderItem\" WHERE \"orderId\" IS NOT DISTINCT FROM $1",[placed.body.id])).toEqual(lines);
    expect(await fixtureCount("SELECT count(*) FROM public.\"AdminAuditLog\" WHERE \"orderId\" IS NOT DISTINCT FROM $1 AND \"action\" IS NOT DISTINCT FROM $2",[placed.body.id,"order.status"])).toBe(2);
    expect(await requireRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[placed.body.id])).toMatchObject({ status: "CANCELLED" });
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
    expect(await fixtureCount("SELECT count(*) FROM public.\"Order\"",[])).toBe(0);
    expect(await fixtureCount("SELECT count(*) FROM public.\"OrderItem\"",[])).toBe(0);
  });

  it("accepts the delivery area in Arabic, as the Arabic checkout sends it", async () => {
    const product = await seededProduct("snake-plant");
    const response = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send({ ...validOrder({ items: [{ productId: product.id, quantity: 1 }] }), area: "الوكرة" });
    expect(response.status).toBe(201);
    expect(response.body.area).toBe("الوكرة");
  });

  it("records a multi-product basket with full quantities and server prices", async () => {
    const firstProduct = await seededProduct("snake-plant");
    const secondProduct = await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",["aloe-vera"]);

    const response = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({
      items: [{ productId: firstProduct.id, quantity: 2 }, { productId: secondProduct.id, quantity: 3 }],
    }));

    expect(response.status).toBe(201);
    expect(await fixtureCount("SELECT count(*) FROM public.\"Order\"",[])).toBe(1);
    expect(await fixtureCount("SELECT count(*) FROM public.\"OrderItem\"",[])).toBe(2);
    expect(await rows<OrderItemRow>("SELECT * FROM public.\"OrderItem\" WHERE \"orderId\" IS NOT DISTINCT FROM $1",[response.body.id])).toEqual(expect.arrayContaining([
      expect.objectContaining({ productId: firstProduct.id, quantity: 2, unitPriceQar: firstProduct.priceQar }),
      expect.objectContaining({ productId: secondProduct.id, quantity: 3, unitPriceQar: secondProduct.priceQar }),
    ]));
  });

  it("refuses a product unpublished while it sat in the cart", async () => {
    const product = await seededProduct("snake-plant");
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"published\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[false,new Date(),product.id]);
    const response = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ items: [{ productId: product.id, quantity: 1 }] }));
    expect(response.status).toBe(400);
    expect(await fixtureCount("SELECT count(*) FROM public.\"Order\"",[])).toBe(0);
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
    expect(await requireRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[placed.body.id])).toMatchObject({ status: "PENDING", paymentStatus: "PENDING" });
  });
});
