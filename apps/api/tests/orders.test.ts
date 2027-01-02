import { rows, first as firstRow } from "../src/lib/db-query.js";
import type { OrderItemRow, ProductRow, OrderRow } from "../src/lib/db-rows.js";
import { fixtureCount, requireRow, attachOne, withItems, attachOptional } from "./sql-fixtures.js";
import { closePool } from "../src/lib/pg-pool.js";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { loggedInAgent, resetDatabase, seededProduct, validOrder } from "./helpers";

describe("orders and admin operations", () => {
  beforeEach(resetDatabase);
  afterAll(() => closePool());

  it("creates a pending order at server-side prices", async () => {
    const product = await seededProduct("house-plant");
    const response = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({
      items: [{ productId: product.id, quantity: 2, unitPriceQar: 1 }],
    }));
    expect(response.status).toBe(201);
    expect(response.body).toEqual(expect.objectContaining({ orderNumber: expect.stringMatching(/^QL-/), subtotalQar: product.priceQar * 2 }));
    expect(response.body).toMatchObject({ status: "PENDING", deliveryChargePending: true });
    expect(await rows<OrderItemRow>("SELECT * FROM public.\"OrderItem\" WHERE \"orderId\" IS NOT DISTINCT FROM $1",[response.body.id])).toMatchObject([{ productId: product.id, quantity: 2, unitPriceQar: product.priceQar }]);
  });

  it("records the full requested quantity within the order limit", async () => {
    const product = await seededProduct("house-plant");
    const response = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ items: [{ productId: product.id, quantity: 99 }] }));
    expect(response.status).toBe(201);
    expect(await fixtureCount("SELECT count(*) FROM public.\"Order\"",[])).toBe(1);
    expect(await rows<OrderItemRow>("SELECT * FROM public.\"OrderItem\" WHERE \"orderId\" IS NOT DISTINCT FROM $1",[response.body.id])).toMatchObject([{ productId: product.id, quantity: 99, unitPriceQar: product.priceQar }]);
    expect(response.body.subtotalQar).toBe(product.priceQar * 99);
  });

  it("lists orders and updates status for an authenticated admin", async () => {
    const product = await seededProduct("house-plant");
    const created = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ items: [{ productId: product.id, quantity: 1 }] }));
    const agent = await loggedInAgent();
    const listed = await agent.get("/api/v1/admin/orders");
    expect(listed.status).toBe(200);
    const updated = await agent.patch(`/api/v1/admin/orders/${created.body.id}/status`).send({ status: "CONFIRMED" });
    expect(updated.status).toBe(200);
    expect(updated.body.status).toBe("CONFIRMED");
  });

  it("supports Semi status names and reports completed sales", async () => {
    const product = await seededProduct("house-plant");
    const created = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ items: [{ productId: product.id, quantity: 1 }] }));
    const agent = await loggedInAgent();
    const accepted = await agent.patch(`/api/v1/admin/orders/${created.body.id}/status`).send({ status: "accepted" });
    expect(accepted.body.status).toBe("CONFIRMED");
    await agent.patch(`/api/v1/admin/orders/${created.body.id}/delivery-fee`).send({ deliveryFeeQar: 0 });
    const completed = await agent.patch(`/api/v1/admin/orders/${created.body.id}/status`).send({ status: "completed" });
    expect(completed.body.status).toBe("DELIVERED");
    const report = await agent.get("/api/v1/admin/sales");
    expect(report.status).toBe(200);
    expect(report.body).toEqual(expect.objectContaining({ orders: 1, revenueQar: product.priceQar }));
  });

  it("deletes a visible set atomically only when every order is deletable", async () => {
    const product = await seededProduct("house-plant");
    const first = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ items: [{ productId: product.id, quantity: 1 }] }));
    const second = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ items: [{ productId: product.id, quantity: 1 }] }));
    const agent = await loggedInAgent();
    await agent.patch(`/api/v1/admin/orders/${first.body.id}/delivery-fee`).send({ deliveryFeeQar: 0 });
    await agent.patch(`/api/v1/admin/orders/${first.body.id}/status`).send({ status: "completed" });

    const rejected = await agent
      .delete("/api/v1/admin/orders")
      .send({ ids: [first.body.id, second.body.id] });

    expect(rejected.status).toBe(409);
    expect(await fixtureCount("SELECT count(*) FROM public.\"Order\" WHERE \"id\"=ANY($1::text[])",[[first.body.id, second.body.id]])).toBe(2);

    await agent.patch(`/api/v1/admin/orders/${second.body.id}/status`).send({ status: "declined" });
    const deleted = await agent
      .delete("/api/v1/admin/orders")
      .send({ ids: [first.body.id, second.body.id] });

    expect(deleted.status).toBe(204);
    expect(await fixtureCount("SELECT count(*) FROM public.\"Order\" WHERE \"id\"=ANY($1::text[])",[[first.body.id, second.body.id]])).toBe(0);
  });
  it("accepts an edited pending order and persists replacement lines transactionally", async () => {
    const housePlant = await seededProduct("house-plant");
    const snakePlant = await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",["snake-plant"]);
    const aloeVera = await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",["aloe-vera"]);
    const fiddleLeaf = await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",["fiddle-leaf-fig"]);
    const agent = await loggedInAgent();

    const created = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({
      items: [
        { productId: housePlant.id, quantity: 2 },
        { productId: snakePlant.id, quantity: 1 },
        { productId: aloeVera.id, quantity: 1 },
      ],
    }));
    const pending = (await agent.get("/api/v1/admin/orders")).body.items
      .find((order: { id: string }) => order.id === created.body.id);

    const byProductId = new Map(
      pending.items.map((item: { id: string; productId: string }) => [item.productId, item]),
    );
    const houseLine = byProductId.get(housePlant.id) as { id: string };
    const snakeLine = byProductId.get(snakePlant.id) as { id: string };
    const aloeLine = byProductId.get(aloeVera.id) as { id: string };

    const accepted = await agent
      .post(`/api/v1/admin/orders/${created.body.id}/accept-edited`)
      .send({
        items: [
          {
            orderItemId: houseLine.id,
            included: true,
            productId: housePlant.id,
            quantity: 1,
          },
          {
            orderItemId: snakeLine.id,
            included: false,
            productId: snakePlant.id,
            quantity: 1,
          },
          {
            orderItemId: aloeLine.id,
            included: true,
            productId: fiddleLeaf.id,
            quantity: 2,
          },
        ],
      });

    expect(accepted.status).toBe(200);
    expect(accepted.body.status).toBe("CONFIRMED");
    expect(accepted.body.subtotalQar).toBe(180 + (260 * 2));
    expect(accepted.body.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ productId: housePlant.id, quantity: 1, unitPriceQar: 180 }),
      expect.objectContaining({ productId: fiddleLeaf.id, quantity: 2, unitPriceQar: 260 }),
    ]));
    expect(accepted.body.items).toHaveLength(2);

    const stored = await attachOne(requireRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[created.body.id]),withItems);
    expect(stored).toMatchObject({ status: "CONFIRMED", subtotalQar: 700, deliveryChargePending: true });
    expect(stored.items).toHaveLength(2);
    expect(stored.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ productId: housePlant.id, quantity: 1, unitPriceQar: 180 }),
      expect.objectContaining({ productId: fiddleLeaf.id, quantity: 2, unitPriceQar: 260 }),
    ]));
  });

  it("accepts the full requested quantity of a published and priced replacement", async () => {
    const housePlant = await seededProduct("house-plant");
    const fiddleLeaf = await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",["fiddle-leaf-fig"]);
    const agent = await loggedInAgent();
    const created = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({
      items: [{ productId: housePlant.id, quantity: 1 }],
    }));
    const pending = (await agent.get("/api/v1/admin/orders")).body.items
      .find((order: { id: string }) => order.id === created.body.id);
    const line = pending.items[0];

    const replacement = await agent
      .post(`/api/v1/admin/orders/${created.body.id}/accept-edited`)
      .send({
        items: [{
          orderItemId: line.id,
          included: true,
          productId: fiddleLeaf.id,
          quantity: 9,
        }],
      });

    expect(replacement.status).toBe(200);
    expect(replacement.body.items[0]).toMatchObject({ productId: fiddleLeaf.id, quantity: 9, unitPriceQar: fiddleLeaf.priceQar });
    for (const field of ["reservedQuantity", "fulfilledQuantity", "shortageQuantity"]) expect(replacement.body.items[0]).not.toHaveProperty(field);
    expect(await attachOptional(firstRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[created.body.id]),withItems))
      .toMatchObject({
        status: "CONFIRMED",
        subtotalQar: fiddleLeaf.priceQar * 9,
        items: [expect.objectContaining({ productId: fiddleLeaf.id, quantity: 9 })],
      });
  });

  it("declines an order idempotently without losing the order lines", async () => {
    const product = await seededProduct("house-plant");
    const agent = await loggedInAgent();
    const created = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({
      items: [{ productId: product.id, quantity: 2 }],
    }));
    await agent.patch(`/api/v1/admin/orders/${created.body.id}/status`).send({ status: "CONFIRMED" }).expect(200);
    const lines = await rows<OrderItemRow>("SELECT * FROM public.\"OrderItem\" WHERE \"orderId\" IS NOT DISTINCT FROM $1",[created.body.id]);
    expect(lines).toMatchObject([{ productId: product.id, quantity: 2, unitPriceQar: product.priceQar }]);

    const declined = await agent
      .patch(`/api/v1/admin/orders/${created.body.id}/status`)
      .send({ status: "declined" });
    expect(declined.status).toBe(200);
    expect(declined.body.status).toBe("CANCELLED");
    expect(await rows<OrderItemRow>("SELECT * FROM public.\"OrderItem\" WHERE \"orderId\" IS NOT DISTINCT FROM $1",[created.body.id])).toEqual(lines);

    const repeated = await agent
      .patch(`/api/v1/admin/orders/${created.body.id}/status`)
      .send({ status: "declined" });
    expect(repeated.status).toBe(200);
    expect(repeated.body.status).toBe("CANCELLED");
    expect(await rows<OrderItemRow>("SELECT * FROM public.\"OrderItem\" WHERE \"orderId\" IS NOT DISTINCT FROM $1",[created.body.id])).toEqual(lines);
    expect(await fixtureCount("SELECT count(*) FROM public.\"AdminAuditLog\" WHERE \"orderId\" IS NOT DISTINCT FROM $1 AND \"action\" IS NOT DISTINCT FROM $2",[created.body.id,"order.status"])).toBe(2);
  });

  it("edits an eligible declined order without restoring it", async () => {
    const product = await seededProduct("house-plant");
    const agent = await loggedInAgent();
    const created = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({
      items: [{ productId: product.id, quantity: 2 }],
    }));
    await agent.patch(`/api/v1/admin/orders/${created.body.id}/status`).send({ status: "declined" }).expect(200);
    const declined = (await agent.get("/api/v1/admin/orders")).body.items.find((order: { id: string }) => order.id === created.body.id);
    const edited = await agent.post(`/api/v1/admin/orders/${created.body.id}/edit-declined`).send({
      items: [{ orderItemId: declined.items[0].id, included: true, productId: product.id, quantity: 1 }],
    }).expect(200);
    expect(edited.body).toMatchObject({ status: "CANCELLED", subtotalQar: product.priceQar, items: [{ productId: product.id, quantity: 1 }] });
    const stored = await requireRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[created.body.id]);
    expect(stored).toMatchObject({ status: "CANCELLED", subtotalQar: product.priceQar });
    expect(await fixtureCount("SELECT count(*) FROM public.\"AdminAuditLog\" WHERE \"orderId\" IS NOT DISTINCT FROM $1 AND \"action\" IS NOT DISTINCT FROM $2",[created.body.id,"order.edit"])).toBe(1);
  });

  it("bulk deletes terminal orders atomically and rejects mixed non-terminal selections", async () => {
    const product = await seededProduct("house-plant");
    const first = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ items: [{ productId: product.id, quantity: 1 }] }));
    const second = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ items: [{ productId: product.id, quantity: 1 }] }));
    const pending = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ items: [{ productId: product.id, quantity: 1 }] }));
    const agent = await loggedInAgent();

    await agent.patch(`/api/v1/admin/orders/${first.body.id}/status`).send({ status: "declined" });
    await agent.patch(`/api/v1/admin/orders/${second.body.id}/delivery-fee`).send({ deliveryFeeQar: 0 });
    await agent.patch(`/api/v1/admin/orders/${second.body.id}/status`).send({ status: "completed" });

    const rejected = await agent.post("/api/v1/admin/orders/bulk-delete").send({
      ids: [first.body.id, pending.body.id],
    });
    expect(rejected.status).toBe(409);
    expect(await rows<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\"=ANY($1::text[])",[[first.body.id, pending.body.id]])).toHaveLength(2);

    const deleted = await agent.post("/api/v1/admin/orders/bulk-delete").send({
      ids: [first.body.id, second.body.id],
    });
    expect(deleted.status).toBe(200);
    expect(deleted.body).toEqual({ deleted: 2 });
    expect(await rows<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\"=ANY($1::text[])",[[first.body.id, second.body.id]])).toHaveLength(0);
    expect(await firstRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[pending.body.id])).not.toBeNull();
  });

  it("accepts omitted, empty, whitespace and padded checkout emails and rejects malformed ones", async () => {
    const product = await seededProduct("house-plant");
    const submit = (payload: Record<string, unknown>) =>
      request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(payload);

    const base = validOrder({ items: [{ productId: product.id, quantity: 1 }] });
    const { email: _ignored, ...withoutEmail } = base;

    for (const payload of [withoutEmail, { ...base, email: "" }, { ...base, email: "   " }]) {
      const res = await submit(payload);
      expect(res.status).toBe(201);
      const saved = await firstRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\"=$1", [res.body.id]);
      expect(saved?.email).toBeNull();
    }

    const padded = await submit({ ...base, email: "  customer@example.com  " });
    expect(padded.status).toBe(201);
    const savedPadded = await firstRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\"=$1", [padded.body.id]);
    expect(savedPadded?.email).toBe("customer@example.com");

    const invalid = await submit({ ...base, email: "not-an-email" });
    expect(invalid.status).toBe(400);
  });
});
