import { rows } from "../src/lib/db-query.js";
import type { AdminAuditLogRow, OrderItemRow, OrderRow, ProductRow } from "../src/lib/db-rows.js";
import { fixtureCount, requireRow, fixtureWriteRow } from "./sql-fixtures.js";
import { closePool } from "../src/lib/pg-pool.js";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { loggedInAgent, resetDatabase, seededProduct, validOrder } from "./helpers";

// Requests that arrive at the same moment (a double tap, two admins, multiple customers) must leave
// order lines, status and payment consistent. A request that loses the race gets a clear refusal, never a half-done change.
describe("orders under simultaneous requests", () => {
  beforeEach(resetDatabase);
  afterAll(() => closePool());

  const REFUSED = [409, 503];

  it("records independent concurrent requests with intact order lines", async () => {
    const product = await seededProduct("house-plant");
    const app = createApp();
    const responses = await Promise.all(Array.from({ length: 8 }, (_, index) =>
      request(app).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).set("Idempotency-Key", `concurrent-attempt-${index}`)
        .send(validOrder({ items: [{ productId: product.id, quantity: 1 }] }))));
    const created = responses.filter((response) => response.status === 201);
    for (const response of responses) expect([201, ...REFUSED]).toContain(response.status);
    expect(created.length).toBeGreaterThan(0);
    expect(new Set(created.map((response) => response.body.id)).size).toBe(created.length);
    for (const line of await rows<OrderItemRow>("SELECT * FROM public.\"OrderItem\"",[])) expect(line).toMatchObject({ productId: product.id, quantity: 1, unitPriceQar: product.priceQar });
    expect(await fixtureCount("SELECT count(*) FROM public.\"Order\"",[])).toBe(created.length);
    expect(await fixtureCount("SELECT count(*) FROM public.\"OrderItem\"",[])).toBe(created.length);
  });

  it("creates one order when the same checkout attempt is sent several times at once", async () => {
    const product = await seededProduct("house-plant");
    const app = createApp();
    const responses = await Promise.all(Array.from({ length: 5 }, () =>
      request(app).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).set("Idempotency-Key", "same-attempt-key-0001")
        .send(validOrder({ items: [{ productId: product.id, quantity: 2 }] }))));
    const numbers = new Set(responses.filter((response) => response.status < 300).map((response) => response.body.orderNumber));
    expect(numbers.size).toBe(1);
    expect(await fixtureCount("SELECT count(*) FROM public.\"Order\"",[])).toBe(1);
    expect(await rows<OrderItemRow>("SELECT * FROM public.\"OrderItem\"",[])).toMatchObject([{ productId: product.id, quantity: 2, unitPriceQar: product.priceQar }]);
  });

  it("records one decline and preserves order lines under simultaneous requests", async () => {
    const product = await seededProduct("house-plant");
    const placed = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ items: [{ productId: product.id, quantity: 4 }] }));
    const admin = await loggedInAgent();
    await admin.patch(`/api/v1/admin/orders/${placed.body.id}/status`).send({ status: "CONFIRMED" }).expect(200);
    const lines = await rows<OrderItemRow>("SELECT * FROM public.\"OrderItem\" WHERE \"orderId\" IS NOT DISTINCT FROM $1",[placed.body.id]);
    expect(lines).toMatchObject([{ productId: product.id, quantity: 4, unitPriceQar: product.priceQar }]);
    const responses = await Promise.all(Array.from({ length: 4 }, () =>
      admin.patch(`/api/v1/admin/orders/${placed.body.id}/status`).send({ status: "declined" })));
    for (const response of responses) expect([200, ...REFUSED]).toContain(response.status);
    expect(await rows<OrderItemRow>("SELECT * FROM public.\"OrderItem\" WHERE \"orderId\" IS NOT DISTINCT FROM $1",[placed.body.id])).toEqual(lines);
    expect((await requireRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[placed.body.id])).status).toBe("CANCELLED");
    expect(await fixtureCount('SELECT count(*) FROM public."AdminAuditLog" WHERE "orderId"=$1 AND action=$2',[placed.body.id,"order.status"])).toBe(2);
  });

  it("never records a payment on an order that was already declined, whichever request lands first", async () => {
    const product = await seededProduct("house-plant");
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"priceQar\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[200,new Date(),product.id]);
    const admin = await loggedInAgent();
    // Four real races, then both deterministic arrival orders. Audit timestamps are
    // transaction-start times, not a reliable ordering of serialized writes.
    for (let round = 0; round < 6; round += 1) {
      const placed = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ items: [{ productId: product.id, quantity: 1 }] })).expect(201);
      const base = `/api/v1/admin/orders/${placed.body.id}`;
      await admin.patch(`${base}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
      const pay = () => admin.patch(`${base}/payment`).send({ paymentStatus: "PAID" });
      const decline = () => admin.patch(`${base}/status`).send({ status: "declined" });
      const [payment, declined] = round < 4 ? await Promise.all([pay(), decline()])
        : round === 4 ? [await pay(), await decline()] : await (async () => { const d = await decline(); return [await pay(), d]; })();
      expect(declined.status).toBe(200);
      expect([200, ...REFUSED]).toContain(payment.status);
      if (round === 4) expect(payment.status).toBe(200);
      if (round === 5) expect(payment.status).toBe(409);
      const order = await requireRow<OrderRow>('SELECT * FROM public."Order" WHERE "id"=$1',[placed.body.id]);
      const entries = await rows<AdminAuditLogRow>('SELECT * FROM public."AdminAuditLog" WHERE "orderId"=$1',[order.id]);
      const declines = entries.filter(entry => entry.action === "order.status");
      const payments = entries.filter(entry => entry.action === "order.payment");
      expect(order.status).toBe("CANCELLED");
      expect(declines).toHaveLength(1);
      expect(JSON.parse(declines[0].detail)).toMatchObject({ from: "PENDING", to: "CANCELLED" });
      if (payment.status === 200) {
        expect(payments).toHaveLength(1);
        expect(JSON.parse(payments[0].detail)).toMatchObject({ from: "PENDING", to: "PAID" });
        expect(order.paymentStatus).toBe("PAID");
        expect(order.paymentVerifiedAt).toBeInstanceOf(Date);
        expect(order.refundRequiredAt).toBeInstanceOf(Date);
        expect(JSON.parse(declines[0].detail)).toMatchObject({ refundFollowUp: "REQUIRED" });
      } else {
        expect(payments).toHaveLength(0);
        expect(order.paymentStatus).toBe("PENDING");
        expect(order.paymentVerifiedAt).toBeNull();
        expect(order.refundRequiredAt).toBeNull();
      }
      const late = await pay();
      expect(late.status).toBe(order.paymentStatus === "PAID" ? 200 : 409);
      const after = await requireRow<OrderRow>('SELECT * FROM public."Order" WHERE "id"=$1',[order.id]);
      expect(after).toMatchObject({ status: order.status, paymentStatus: order.paymentStatus,
        paymentVerifiedAt: order.paymentVerifiedAt, paymentVerifiedBy: order.paymentVerifiedBy,
        refundRequiredAt: order.refundRequiredAt, transactionReference: order.transactionReference });
      expect(await fixtureCount('SELECT count(*) FROM public."AdminAuditLog" WHERE "orderId"=$1 AND action=$2',[order.id,"order.payment"])).toBe(payments.length);
    }
  });

  it("keeps the delivery charge and its record in step when it is corrected and paid together", async () => {
    const product = await seededProduct("house-plant");
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"priceQar\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[100,new Date(),product.id]);
    const admin = await loggedInAgent();
    const placed = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ items: [{ productId: product.id, quantity: 1 }] }));
    await admin.patch(`/api/v1/admin/orders/${placed.body.id}/delivery-fee`).send({ deliveryFeeQar: 10 }).expect(200);
    await Promise.all([
      admin.patch(`/api/v1/admin/orders/${placed.body.id}/delivery-fee`).send({ deliveryFeeQar: 25 }),
      admin.patch(`/api/v1/admin/orders/${placed.body.id}/payment`).send({ paymentStatus: "PAID" }),
    ]);
    const order = await requireRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[placed.body.id]);
    const recorded: number[] = (await rows<AdminAuditLogRow>('SELECT * FROM public."AdminAuditLog" WHERE "orderId"=$1 AND action=$2 ORDER BY "createdAt",id',[order.id,"order.deliveryFee"]))
      .map((entry: { detail: string }) => JSON.parse(entry.detail).to);
    // Whatever the order of arrival, the stored charge is the last one that was recorded.
    expect(order.deliveryFeeQar).toBe(recorded[recorded.length - 1]);
    expect([10, 25]).toContain(order.deliveryFeeQar);
  });
});
