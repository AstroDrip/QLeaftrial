import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeEach, expect, it } from "vitest";
import { closePool } from "../../src/lib/pg-pool.js";
import { execute, first, rows } from "../../src/lib/db-query.js";
import { createApp } from "../../src/app";
import { loggedInAgent, resetDatabase, seededProduct, validOrder } from "../helpers";

beforeEach(async () => { delete process.env.EMAIL_PROVIDER_API_KEY; await resetDatabase(); });
afterAll(() => closePool());

async function setup() {
  await seededProduct("house-plant");
  const [indoor, outdoor] = await rows<{ id: string }>(`SELECT "id" FROM public."Product" WHERE "published" AND "priceQar">0 ORDER BY "slug" LIMIT 2`);
  for (const [productId, slug] of [[indoor.id, "office-plants"], [outdoor.id, "trees"]]) {
    await execute(`DELETE FROM public."ProductCategory" WHERE "productId"=$1`, [productId]);
    await execute(`INSERT INTO public."ProductCategory" ("productId","categoryId") SELECT $1,"id" FROM public."Category" WHERE "slug"=$2`, [productId, slug]);
  }
  const app = createApp();
  const admin = await loggedInAgent();
  const place = async (productId: string) => {
    const placed = await request(app).post("/api/v1/orders").set("Idempotency-Key", `gate-${randomUUID()}`)
      .send(validOrder({ items: [{ productId, quantity: 1 }] })).expect(201);
    const url = `/api/v1/admin/orders/${placed.body.id}`;
    const line = await first<{ id: string }>(`SELECT "id" FROM public."OrderItem" WHERE "orderId"=$1`, [placed.body.id]);
    return { url, lineId: line!.id, status: (value: string) => admin.patch(`${url}/status`).send({ status: value }) };
  };
  return { admin, indoor, outdoor, place };
}

it("accepts an outdoor order only after its surcharge is confirmed", async () => {
  const { admin, outdoor, place } = await setup();
  const order = await place(outdoor.id);
  expect((await order.status("CONFIRMED").expect(409)).body.error.code).toBe("PRICE_CONFIRMATION_PENDING");
  await admin.patch(`${order.url}/prices`).send({ items: [{ orderItemId: order.lineId, surchargeQar: 0 }] }).expect(200);
  await order.status("CONFIRMED").expect(200);
});

it("saves an edit that swaps in an outdoor plant but leaves the order pending", async () => {
  const { admin, indoor, outdoor, place } = await setup();
  const order = await place(indoor.id);
  const edited = await admin.post(`${order.url}/accept-edited`).send({ items: [{ orderItemId: order.lineId, productId: outdoor.id, quantity: 1, included: true }] }).expect(200);
  expect(edited.body).toMatchObject({ status: "PENDING", priceConfirmationPending: true });
  const line = await first<{ id: string }>(`SELECT "id" FROM public."OrderItem" WHERE "productId"=$1`, [outdoor.id]);
  await admin.patch(`${order.url}/prices`).send({ items: [{ orderItemId: line!.id, surchargeQar: 25 }] }).expect(200);
  await order.status("CONFIRMED").expect(200);
  const saved = await first<{ editSummary: string }>(`SELECT "editSummary" FROM public."Order" LIMIT 1`);
  expect(saved!.editSummary).toContain("replaced");
});

it("marks an order delivered only after the delivery charge is confirmed", async () => {
  const { admin, indoor, place } = await setup();
  const order = await place(indoor.id);
  await order.status("CONFIRMED").expect(200);
  expect((await order.status("DELIVERED").expect(409)).body.error.code).toBe("DELIVERY_CHARGE_PENDING");
  await admin.patch(`${order.url}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
  await order.status("DELIVERED").expect(200);
});

it("returns the first plant when the same creation request is sent again, even at the same moment", async () => {
  const { admin } = await setup();
  const body = { requestId: randomUUID(), name: "Retry Palm", description: "A palm used to check retries.", category: "Trees", priceQar: 90 };
  const [a, b] = await Promise.all([admin.post("/api/v1/admin/products").send(body), admin.post("/api/v1/admin/products").send(body)]);
  expect([a.status, b.status]).toEqual([201, 201]);
  const again = await admin.post("/api/v1/admin/products").send(body).expect(201);
  expect(again.body).toMatchObject({ id: body.requestId, alreadyCreated: true });
  expect(await rows(`SELECT 1 FROM public."Product" WHERE "name"='Retry Palm'`)).toHaveLength(1);
});
