import { failSqlOnce } from "./sql-faults.js";
import { rows } from "../src/lib/db-query.js";
import type { ProductRow, AdminAuditLogRow, OrderRow } from "../src/lib/db-rows.js";
import { fixtureCount, fixtureWriteRow, requireRow } from "./sql-fixtures.js";
import { closePool } from "../src/lib/pg-pool.js";
import { verifyPaidOrderArchive } from "./order-archive-scenario";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { loggedInAgent, resetDatabase, seededProduct, validOrder } from "./helpers";

// Money and order-state rules: what an admin may change, when, and that every such change is attributed.
describe("order money and state integrity", () => {
  beforeEach(resetDatabase);
  afterAll(() => closePool());

  it("archives paid delivered orders without losing invoices, sales or Sheets eligibility", verifyPaidOrderArchive);

  it.each([{ published: false }, { priceQar: 0 }])("rejects a stale cart when the product becomes unavailable (%j)", async (data) => {
    const product = await seededProduct("house-plant");
    if (data.published === false) await fixtureWriteRow<ProductRow>('UPDATE public."Product" SET published=false,"updatedAt"=$1 WHERE id=$2 RETURNING *',[new Date(),product.id]);
    else await fixtureWriteRow<ProductRow>('UPDATE public."Product" SET "priceQar"=0,"updatedAt"=$1 WHERE id=$2 RETURNING *',[new Date(),product.id]);
    const before = await fixtureCount("SELECT count(*) FROM public.\"Order\"",[]);
    const response = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ items: [{ productId: product.id, quantity: 1 }] }));
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("PRODUCT_NOT_FOUND");
    expect(await fixtureCount("SELECT count(*) FROM public.\"Order\"",[])).toBe(before);
    expect(await fixtureCount("SELECT count(*) FROM public.\"OrderItem\"",[])).toBe(0);
  });

  async function placed(priceQar = 120, quantity = 1) {
    const product = await seededProduct("house-plant");
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"priceQar\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[priceQar,new Date(),product.id]);
    const response = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ items: [{ productId: product.id, quantity }] }));
    expect(response.status).toBe(201);
    return response.body as { id: string; orderNumber: string };
  }
  const audit = (orderId: string) => rows<AdminAuditLogRow>("SELECT * FROM public.\"AdminAuditLog\" WHERE \"orderId\" IS NOT DISTINCT FROM $1 ORDER BY \"createdAt\" ASC",[orderId]);

  it("verifies Fawran only after the fee is final and records refund follow-up on decline", async () => {
    const product = await seededProduct("house-plant");
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"priceQar\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[100,new Date(),product.id]);
    const submit = () => request(createApp()).post("/api/v1/orders")
      .set("Idempotency-Key", "fawran-checkout-key-0001")
      .send(validOrder({ paymentMethod: "FAWRAN", items: [{ productId: product.id, quantity: 1 }] }));
    vi.stubEnv("FAWRAN_RECIPIENT_NAME", "");
    vi.stubEnv("FAWRAN_RECIPIENT_IDENTIFIER", "");
    try {
      await submit().expect(409);
      vi.stubEnv("FAWRAN_RECIPIENT_NAME", "Test fixture merchant");
      vi.stubEnv("FAWRAN_RECIPIENT_IDENTIFIER", "fixture-only");
      const { body: order } = await submit().expect(201);
      expect(order).toMatchObject({ paymentMethod: "FAWRAN", paymentStatus: "PENDING", deliveryChargePending: true });
      const path = `/api/v1/admin/orders/${order.id}`;
      await request(createApp()).patch(`${path}/payment`).send({ paymentStatus: "PAID" }).expect(401);
      const admin = await loggedInAgent();
      await admin.patch(`${path}/payment`).send({ paymentStatus: "PAID" }).expect(409);
      await admin.patch(`${path}/delivery-fee`).send({ deliveryFeeQar: 15 }).expect(200);
      const { body: confirmed } = await admin.patch(`${path}/payment`).send({ paymentStatus: "PAID" }).expect(200);
      expect(confirmed).toMatchObject({ status: "PENDING", paymentStatus: "PAID", paymentVerifiedAt: expect.any(String), paymentVerifiedBy: expect.any(String) });
      await admin.patch(`${path}/payment`).send({ paymentStatus: "PAID" }).expect(200);
      const { body: declined } = await admin.patch(`${path}/status`).send({ status: "CANCELLED" }).expect(200);
      expect(declined).toMatchObject({ status: "CANCELLED", paymentStatus: "PAID", refundRequiredAt: expect.any(String) });
      const logs = await audit(order.id);
      expect(logs.filter((entry: { action: string }) => entry.action === "order.payment")).toHaveLength(1);
      expect(logs.some((entry: { detail: string }) => entry.detail.includes("refundFollowUp"))).toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("returns only what the customer needs when an order is placed", async () => {
    const product = await seededProduct("house-plant");
    const response = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).set("Idempotency-Key", "customer-view-key-0001")
      .send(validOrder({ items: [{ productId: product.id, quantity: 2 }] }));
    expect(response.status).toBe(201);
    expect(Object.keys(response.body).sort()).toEqual(["area", "createdAt", "deliveryChargePending", "deliveryFeeQar", "id", "items", "orderNumber", "paymentMethod", "paymentStatus", "priceConfirmationPending", "status", "subtotalQar"]);
    expect(Object.keys(response.body.items[0]).sort()).toEqual(["priceToConfirm", "productId", "productName", "quantity", "unitPriceQar"]);
    const text = JSON.stringify(response.body);
    for (const internal of ["idempotencyKey", "customer-view-key-0001", "sheetSync", "editSummary", "updatedAt", "sku", "aisha@example.com", "5555 1234"]) expect(text).not.toContain(internal);
    // A replay of the same attempt gets the same safe view.
    const replay = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).set("Idempotency-Key", "customer-view-key-0001")
      .send(validOrder({ items: [{ productId: product.id, quantity: 2 }] }));
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(response.body);
  });

  it("keeps a Fawran reference private and does not treat it as payment", async () => {
    const product = await seededProduct("house-plant");
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"priceQar\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[160,new Date(),product.id]);
    vi.stubEnv("FAWRAN_RECIPIENT_NAME", "Test fixture merchant");
    vi.stubEnv("FAWRAN_RECIPIENT_IDENTIFIER", "fixture-only");
    try {
      const payload = {
        ...validOrder({ items: [{ productId: product.id, quantity: 1 }] }),
        paymentMethod: "FAWRAN", transactionReference: "fixture-ref-123",
      };
      const send = (reference: string) => request(createApp()).post("/api/v1/orders")
        .set("Idempotency-Key", "fawran-reference-key-0001").send({ ...payload, transactionReference: reference });
      const { body: order } = await send(payload.transactionReference).expect(201);
      expect(order.paymentStatus).toBe("PENDING");
      expect(order).not.toHaveProperty("transactionReference");
      await send(payload.transactionReference).expect(200);
      await send("changed-reference").expect(409);
      const admin = await loggedInAgent();
      const stored = (await admin.get(`/api/v1/admin/orders/${order.id}`).expect(200)).body;
      expect(stored.transactionReference).toBe(payload.transactionReference);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("never lets a declined order become paid", async () => {
    const order = await placed();
    const admin = await loggedInAgent();
    await admin.patch(`/api/v1/admin/orders/${order.id}/status`).send({ status: "declined" }).expect(200);
    const response = await admin.patch(`/api/v1/admin/orders/${order.id}/payment`).send({ paymentStatus: "PAID" });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("ORDER_CLOSED");
    expect((await requireRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[order.id])).paymentStatus).toBe("PENDING");
  });

  it("answers 404 for an unknown order and 503, not 404, when the database is down", async () => {
    const admin = await loggedInAgent();
    expect((await admin.patch("/api/v1/admin/orders/does-not-exist/payment").send({ paymentStatus: "PAID" })).status).toBe(404);
    const order = await placed(200);
    const fault=failSqlOnce(sql=>sql.includes('FROM public."Order"')&&sql.includes('FOR UPDATE'),Object.assign(new Error('Connection terminated'),{code:'08006'}));
    try {
      const response = await admin.patch(`/api/v1/admin/orders/${order.id}/payment`).send({ paymentStatus: "PAID" });
      expect(response.status).toBe(503);
      expect(response.body.error.code).not.toBe("ORDER_NOT_FOUND");
    } finally {
      fault.restore();
    }
  });

  it("will not mark an order paid while its delivery charge is still to be confirmed", async () => {
    const order = await placed(120);
    const admin = await loggedInAgent();
    const early = await admin.patch(`/api/v1/admin/orders/${order.id}/payment`).send({ paymentStatus: "PAID" });
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe("DELIVERY_CHARGE_PENDING");
    await admin.patch(`/api/v1/admin/orders/${order.id}/delivery-fee`).send({ deliveryFeeQar: 15 }).expect(200);
    await admin.patch(`/api/v1/admin/orders/${order.id}/payment`).send({ paymentStatus: "PAID" }).expect(200);
  });

  it("records a corrected delivery charge and refuses to change it once the order is paid", async () => {
    const order = await placed(120);
    const admin = await loggedInAgent();
    await admin.patch(`/api/v1/admin/orders/${order.id}/delivery-fee`).send({ deliveryFeeQar: 15 }).expect(200);
    await admin.patch(`/api/v1/admin/orders/${order.id}/delivery-fee`).send({ deliveryFeeQar: 20 }).expect(200);
    const changes = (await audit(order.id)).filter((entry: { action: string }) => entry.action === "order.deliveryFee");
    expect(changes).toHaveLength(2);
    expect(JSON.parse(changes[0].detail)).toEqual({ from: null, to: 15 });
    expect(JSON.parse(changes[1].detail)).toEqual({ from: 15, to: 20 });
    expect(changes[1].adminName).toBeTruthy();
    expect(changes[1].adminUserId).toBeTruthy();
    expect((await requireRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[order.id]) as any).deliveryFeeConfirmedBy).toBe(changes[1].adminName);

    await admin.patch(`/api/v1/admin/orders/${order.id}/payment`).send({ paymentStatus: "PAID" }).expect(200);
    const late = await admin.patch(`/api/v1/admin/orders/${order.id}/delivery-fee`).send({ deliveryFeeQar: 5 });
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe("DELIVERY_FEE_FINAL");
    expect((await requireRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[order.id])).deliveryFeeQar).toBe(20);
    // Entering the same figure again is not a change and is not logged.
    const before = (await audit(order.id)).length;
    await admin.patch(`/api/v1/admin/orders/${order.id}/payment`).send({ paymentStatus: "PAID" }).expect(200);
    expect((await audit(order.id)).length).toBe(before);
  });

  it("attributes status, payment and deletion to the admin who did them, and keeps the record after deletion", async () => {
    const order = await placed(200);
    await fixtureWriteRow<OrderRow>("UPDATE public.\"Order\" SET \"deliveryChargePending\"=$1,\"deliveryFeeConfirmedAt\"=$2,\"updatedAt\"=$3 WHERE \"id\" IS NOT DISTINCT FROM $4 RETURNING *",[false,new Date(),new Date(),order.id]);
    const admin = await loggedInAgent();
    await admin.patch(`/api/v1/admin/orders/${order.id}/status`).send({ status: "accepted" }).expect(200);
    await admin.patch(`/api/v1/admin/orders/${order.id}/payment`).send({ paymentStatus: "PAID" }).expect(200);
    await admin.patch(`/api/v1/admin/orders/${order.id}/delivery-fee`).send({ deliveryFeeQar: 0 });
    await admin.patch(`/api/v1/admin/orders/${order.id}/status`).send({ status: "completed" }).expect(200);
    await admin.delete(`/api/v1/admin/orders/${order.id}`).expect(409);
    const entries = await audit(order.id);
    expect(entries.map((entry: { action: string }) => entry.action)).toEqual(["order.status", "order.payment", "order.status"]);
    expect(JSON.parse(entries[1].detail)).toEqual({ from: "PENDING", to: "PAID" });
    for (const entry of entries) {
      expect(entry.orderNumber).toBe(order.orderNumber);
      expect(entry.adminUserId).toBeTruthy();
    }
    const listed = await admin.get(`/api/v1/admin/audit?orderNumber=${order.orderNumber}`).expect(200);
    expect(listed.body.items).toHaveLength(3);
    const declined = await placed(200);
    await admin.patch(`/api/v1/admin/orders/${declined.id}/status`).send({ status: "declined" }).expect(200);
    await admin.delete(`/api/v1/admin/orders/${declined.id}`).expect(204);
    const deletionEntries = await audit(declined.id);
    expect(deletionEntries.map((entry: { action: string }) => entry.action)).toEqual(["order.status", "order.delete"]);
    expect(deletionEntries[1].adminUserId).toBe(entries[0].adminUserId);
    expect((await request(createApp()).get("/api/v1/admin/audit")).status).toBe(401);
  });

  it("reports merchandise, delivery charges and totals separately", async () => {
    const admin = await loggedInAgent();
    const first = await placed(120); // owner agrees a 15 QAR fee
    await admin.patch(`/api/v1/admin/orders/${first.id}/delivery-fee`).send({ deliveryFeeQar: 15 }).expect(200);
    const second = await placed(200); // owner explicitly agrees a zero fee
    await admin.patch(`/api/v1/admin/orders/${second.id}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
    for (const order of [first, second]) {
      await admin.patch(`/api/v1/admin/orders/${order.id}/status`).send({ status: "accepted" }).expect(200);
      await admin.patch(`/api/v1/admin/orders/${order.id}/status`).send({ status: "completed" }).expect(200);
    }
    const pending = await admin.get("/api/v1/admin/dashboard").expect(200);
    expect(pending.body).toMatchObject({ pendingPayoutsQar: 335, pendingMerchandiseQar: 320, pendingDeliveryQar: 15 });
    await admin.patch(`/api/v1/admin/orders/${first.id}/payment`).send({ paymentStatus: "PAID" }).expect(200);
    const report = await admin.get("/api/v1/admin/sales").expect(200);
    expect(report.body).toMatchObject({
      orders: 2,
      revenueQar: 320, paidRevenueQar: 120, unpaidRevenueQar: 200, // merchandise, as before
      merchandiseQar: 320, deliveryQar: 15, totalQar: 335, paidTotalQar: 135, unpaidTotalQar: 200,
    });
    expect(report.body.byDay[0]).toMatchObject({ orders: 2, revenueQar: 320, deliveryQar: 15, totalQar: 335 });
  });

  it("excludes delivered orders with unresolved provisional plant pricing from confirmed sales", async () => {
    const admin = await loggedInAgent();
    const confirmed = await placed(120, 1);
    const provisional = await placed(200, 2);

    await admin.patch(`/api/v1/admin/orders/${confirmed.id}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
    for (const order of [confirmed, provisional]) {
      await admin.patch(`/api/v1/admin/orders/${order.id}/status`).send({ status: "accepted" }).expect(200);
      await admin.patch(`/api/v1/admin/orders/${order.id}/delivery-fee`).send({ deliveryFeeQar: 0 });
      await admin.patch(`/api/v1/admin/orders/${order.id}/status`).send({ status: "completed" }).expect(200);
    }
    await admin.patch(`/api/v1/admin/orders/${confirmed.id}/payment`).send({ paymentStatus: "PAID" }).expect(200);
    await fixtureWriteRow<OrderRow>(
      'UPDATE public."Order" SET "priceConfirmationPending"=TRUE,"updatedAt"=$1 WHERE "id"=$2 RETURNING *',
      [new Date(), provisional.id],
    );

    const report = await admin.get("/api/v1/admin/sales").expect(200);
    expect(report.body).toMatchObject({
      orders: 1,
      revenueQar: 120,
      paidRevenueQar: 120,
      unpaidRevenueQar: 0,
      merchandiseQar: 120,
      deliveryQar: 0,
      totalQar: 120,
      paidTotalQar: 120,
      unpaidTotalQar: 0,
    });
    expect(report.body.byDay).toHaveLength(1);
    expect(report.body.byDay[0]).toMatchObject({ orders: 1, revenueQar: 120, deliveryQar: 0, totalQar: 120 });
    expect(report.body.topItems).toHaveLength(1);
    expect(report.body.topItems[0]).toMatchObject({ quantity: 1 });
  });
});
