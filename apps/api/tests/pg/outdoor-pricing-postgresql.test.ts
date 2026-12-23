import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeEach, expect, it } from "vitest";
import { closePool } from "../../src/lib/pg-pool.js";
import { execute, first, rows } from "../../src/lib/db-query.js";
import { createApp } from "../../src/app";
import { loggedInAgent, resetDatabase, seededProduct, validOrder } from "../helpers";

beforeEach(async () => { delete process.env.EMAIL_PROVIDER_API_KEY; await resetDatabase(); });
afterAll(() => closePool());

async function place(outdoor = true) {
  await seededProduct("house-plant");
  const [plant, indoor] = await rows<{ id: string; priceQar: number }>(`SELECT "id","priceQar" FROM public."Product" WHERE "published" AND "priceQar">0 ORDER BY "slug" LIMIT 2`);
  for (const [productId, slug] of [[plant.id, outdoor ? "trees" : "office-plants"], [indoor.id, "office-plants"]]) {
    await execute(`DELETE FROM public."ProductCategory" WHERE "productId"=$1`, [productId]);
    await execute(`INSERT INTO public."ProductCategory" ("productId","categoryId") SELECT $1,"id" FROM public."Category" WHERE "slug"=$2`, [productId, slug]);
    expect(await first(`SELECT 1 FROM public."ProductCategory" WHERE "productId"=$1`, [productId])).toBeTruthy();
  }
  const app = createApp();
  const placed = await request(app).post("/api/v1/orders").set("Idempotency-Key", `outdoor-${randomUUID()}`)
    .send(validOrder({ items: [{ productId: plant.id, quantity: 2 }, { productId: indoor.id, quantity: 1 }] })).expect(201);
  const admin = await loggedInAgent();
  const url = `/api/v1/admin/orders/${placed.body.id}`;
  const lines = await rows<{ id: string; productId: string; priceToConfirm: boolean }>(`SELECT "id","productId","priceToConfirm" FROM public."OrderItem"`);
  const outdoorLine = lines.find((line) => line.productId === plant.id)!;
  const indoorLine = lines.find((line) => line.productId === indoor.id)!;
  return { app, admin, url, placed: placed.body, plant, indoor, outdoorLine, indoorLine, subtotal: plant.priceQar * 2 + indoor.priceQar };
}
const paid = (admin: Awaited<ReturnType<typeof loggedInAgent>>, url: string) => admin.patch(`${url}/payment`).send({ paymentStatus: "PAID" });

it("flags only outdoor lines and keeps the starting price as the initial total", async () => {
  const { placed, outdoorLine, indoorLine, subtotal } = await place();
  expect(outdoorLine.priceToConfirm).toBe(true);
  expect(indoorLine.priceToConfirm).toBe(false);
  expect(placed).toMatchObject({ subtotalQar: subtotal, priceConfirmationPending: true });
  expect(placed.items.filter((item: { priceToConfirm: boolean }) => item.priceToConfirm)).toHaveLength(1);
});

it("leaves an indoor-only order exactly as before", async () => {
  const { placed, admin, url } = await place(false);
  expect(placed.priceConfirmationPending).toBe(false);
  await admin.patch(`${url}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
  await paid(admin, url).expect(200);
});

it("blocks Paid until the admin confirms the price, then totals the agreed amount", async () => {
  const { admin, url, outdoorLine, indoorLine, plant, indoor } = await place();
  await admin.patch(`${url}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
  expect((await paid(admin, url).expect(409)).body.error.code).toBe("PRICE_CONFIRMATION_PENDING");
  const agreed = plant.priceQar + 75;
  await admin.patch(`${url}/prices`).send({ items: [{ orderItemId: indoorLine.id, unitPriceQar: 1 }] }).expect(400);
  await admin.patch(`${url}/prices`).send({ items: [] }).expect(400);
  await admin.patch(`${url}/prices`).send({ items: [{ orderItemId: outdoorLine.id, unitPriceQar: 0 }] }).expect(400);
  const done = await admin.patch(`${url}/prices`).send({ items: [{ orderItemId: outdoorLine.id, unitPriceQar: agreed }] }).expect(200);
  expect(done.body).toMatchObject({ priceConfirmationPending: false, subtotalQar: agreed * 2 + indoor.priceQar });
  expect(await rows(`SELECT 1 FROM public."AdminAuditLog" WHERE "action"='order.price'`)).toHaveLength(1);
  await paid(admin, url).expect(200);
  await admin.patch(`${url}/prices`).send({ items: [{ orderItemId: outdoorLine.id, unitPriceQar: agreed + 1 }] }).expect(409);
});

it("requires an admin", async () => {
  const { app, url, outdoorLine } = await place();
  await request(app).patch(`${url}/prices`).send({ items: [{ orderItemId: outdoorLine.id, unitPriceQar: 900 }] }).expect(401);
});

it("keeps the confirmed price through accept-with-edits, and clears the flag when the plant is removed", async () => {
  const { admin, url, outdoorLine, indoorLine, plant, indoor } = await place();
  await admin.patch(`${url}/prices`).send({ items: [{ orderItemId: outdoorLine.id, unitPriceQar: 900 }] }).expect(200);
  const edited = await admin.post(`${url}/accept-edited`).send({ items: [
    { orderItemId: outdoorLine.id, productId: plant.id, quantity: 1, included: true },
    { orderItemId: indoorLine.id, productId: indoor.id, quantity: 1, included: true },
  ] }).expect(200);
  expect(edited.body).toMatchObject({ priceConfirmationPending: false, subtotalQar: 900 + indoor.priceQar });
});

it("recomputes the flag when an unconfirmed outdoor line is removed", async () => {
  const { admin, url, outdoorLine, indoorLine, plant, indoor } = await place();
  const edited = await admin.post(`${url}/accept-edited`).send({ items: [
    { orderItemId: outdoorLine.id, productId: plant.id, quantity: 2, included: false },
    { orderItemId: indoorLine.id, productId: indoor.id, quantity: 1, included: true },
  ] }).expect(200);
  expect(edited.body.priceConfirmationPending).toBe(false);
});
