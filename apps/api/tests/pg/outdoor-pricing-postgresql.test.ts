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
  await execute(`UPDATE public."Product" SET "priceQar"=300 WHERE "id"=$1`, [plant.id]);
  await execute(`UPDATE public."Product" SET "priceQar"=75 WHERE "id"=$1`, [indoor.id]);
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
  const lines = await rows<{ id: string; productId: string; priceToConfirm: boolean; priceSurchargeQar: number; unitPriceQar: number }>(
    `SELECT "id","productId","priceToConfirm","priceSurchargeQar","unitPriceQar" FROM public."OrderItem" WHERE "orderId"=$1`,
    [placed.body.id],
  );
  const outdoorLine = lines.find((line) => line.productId === plant.id)!;
  const indoorLine = lines.find((line) => line.productId === indoor.id)!;
  return { app, admin, url, placed: placed.body, plant: { ...plant, priceQar: 300 }, indoor: { ...indoor, priceQar: 75 }, outdoorLine, indoorLine, subtotal: 675 };
}
const paid = (admin: Awaited<ReturnType<typeof loggedInAgent>>, url: string) => admin.patch(`${url}/payment`).send({ paymentStatus: "PAID" });

it("flags only outdoor lines with zero initial surcharge and keeps base subtotal (300*2 + 75 = 675)", async () => {
  const { placed, outdoorLine, indoorLine, subtotal } = await place();
  expect(outdoorLine).toMatchObject({ priceToConfirm: true, priceSurchargeQar: 0, unitPriceQar: 300 });
  expect(indoorLine).toMatchObject({ priceToConfirm: false, priceSurchargeQar: 0, unitPriceQar: 75 });
  expect(placed).toMatchObject({ subtotalQar: subtotal, priceConfirmationPending: true });
});

it("leaves an indoor-only order unflagged and payable", async () => {
  const { placed, admin, url } = await place(false);
  expect(placed.priceConfirmationPending).toBe(false);
  await admin.patch(`${url}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
  await paid(admin, url).expect(200);
});

it("adds surcharge per unit (300 + 80 = 380, qty 2 -> 760 + 75 = 835), supports 0, and corrects from base without accumulating", async () => {
  const { admin, url, outdoorLine } = await place();
  await admin.patch(`${url}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);

  const added = await admin.patch(`${url}/prices`).send({ items: [{ orderItemId: outdoorLine.id, surchargeQar: 80 }] }).expect(200);
  expect(added.body).toMatchObject({ priceConfirmationPending: false, subtotalQar: 835 });
  expect(added.body.items.find((item: { id: string }) => item.id === outdoorLine.id)).toMatchObject({ unitPriceQar: 380, priceSurchargeQar: 80 });

  // Correcting surcharge from 80 to 20 must recover base 300 and produce 320 (not 380 + 20 = 400).
  const corrected = await admin.patch(`${url}/prices`).send({ items: [{ orderItemId: outdoorLine.id, surchargeQar: 20 }] }).expect(200);
  expect(corrected.body).toMatchObject({ priceConfirmationPending: false, subtotalQar: 715 });
  expect(corrected.body.items.find((item: { id: string }) => item.id === outdoorLine.id)).toMatchObject({ unitPriceQar: 320, priceSurchargeQar: 20 });

  // Surcharge of 0 is valid and confirms the starting price.
  const zeroOrder = await place();
  const confirmedZero = await zeroOrder.admin.patch(`${zeroOrder.url}/prices`).send({ items: [{ orderItemId: zeroOrder.outdoorLine.id, surchargeQar: 0 }] }).expect(200);
  expect(confirmedZero.body).toMatchObject({ priceConfirmationPending: false, subtotalQar: 675 });
});

it("validates surcharges and blocks Paid until confirmed", async () => {
  const { admin, url, outdoorLine, indoorLine } = await place();
  await admin.patch(`${url}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
  expect((await paid(admin, url).expect(409)).body.error.code).toBe("PRICE_CONFIRMATION_PENDING");

  await admin.patch(`${url}/prices`).send({ items: [{ orderItemId: indoorLine.id, surchargeQar: 10 }] }).expect(400);
  await admin.patch(`${url}/prices`).send({ items: [] }).expect(400);
  await admin.patch(`${url}/prices`).send({ items: [{ orderItemId: outdoorLine.id, surchargeQar: -1 }] }).expect(400);
  await admin.patch(`${url}/prices`).send({ items: [{ orderItemId: outdoorLine.id, surchargeQar: 12.5 }] }).expect(400);
  await admin.patch(`${url}/prices`).send({ items: [{ orderItemId: outdoorLine.id, surchargeQar: 10 }, { orderItemId: outdoorLine.id, surchargeQar: 10 }] }).expect(400);

  await admin.patch(`${url}/prices`).send({ items: [{ orderItemId: outdoorLine.id, surchargeQar: 50 }] }).expect(200);
  await paid(admin, url).expect(200);
  await admin.patch(`${url}/prices`).send({ items: [{ orderItemId: outdoorLine.id, surchargeQar: 60 }] }).expect(409);
});

it("blocks DELIVERED and completed alias until outdoor surcharges are confirmed, without creating review invitations", async () => {
  const { admin, url, placed, outdoorLine } = await place();
  // An order accepted before acceptance was gated on the surcharge.
  await execute(`UPDATE public."Order" SET "status"='CONFIRMED' WHERE "id"=$1`, [placed.id]);

  for (const statusValue of ["DELIVERED", "completed"]) {
    const blocked = await admin.patch(`${url}/status`).send({ status: statusValue }).expect(409);
    expect(blocked.body.error.code).toBe("PRICE_CONFIRMATION_PENDING");
    expect(await first<{ status: string }>(`SELECT "status" FROM public."Order" WHERE "id"=$1`, [placed.id])).toMatchObject({ status: "CONFIRMED" });
    expect(await rows(`SELECT 1 FROM public."OrderReviewInvitation" WHERE "orderId"=$1`, [placed.id])).toHaveLength(0);
    expect(await rows(`SELECT 1 FROM public."NotificationOutbox" WHERE "orderId"=$1 AND "eventType"='REVIEW_INVITE'`, [placed.id])).toHaveLength(0);
  }

  await admin.patch(`${url}/prices`).send({ items: [{ orderItemId: outdoorLine.id, surchargeQar: 80 }] }).expect(200);
  await admin.patch(`${url}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
  const delivered = await admin.patch(`${url}/status`).send({ status: "DELIVERED" }).expect(200);
  expect(delivered.body).toMatchObject({ status: "DELIVERED", subtotalQar: 835 });
  expect(await rows(`SELECT 1 FROM public."OrderReviewInvitation" WHERE "orderId"=$1`, [placed.id])).toHaveLength(1);
});

it("requires an admin", async () => {
  const { app, url, outdoorLine } = await place();
  await request(app).patch(`${url}/prices`).send({ items: [{ orderItemId: outdoorLine.id, surchargeQar: 50 }] }).expect(401);
});

it("preserves confirmed surcharge through accept-edited, resets on substitution, and clears flag when removed", async () => {
  const { admin, url, outdoorLine, indoorLine, plant, indoor } = await place();
  await admin.patch(`${url}/prices`).send({ items: [{ orderItemId: outdoorLine.id, surchargeQar: 80 }] }).expect(200);
  const edited = await admin.post(`${url}/accept-edited`).send({ items: [
    { orderItemId: outdoorLine.id, productId: plant.id, quantity: 1, included: true },
    { orderItemId: indoorLine.id, productId: indoor.id, quantity: 1, included: true },
  ] }).expect(200);
  expect(edited.body).toMatchObject({ priceConfirmationPending: false, subtotalQar: 380 + 75 });

  // Removing an unconfirmed outdoor line clears priceConfirmationPending.
  const second = await place();
  const removed = await second.admin.post(`${second.url}/accept-edited`).send({ items: [
    { orderItemId: second.outdoorLine.id, productId: second.plant.id, quantity: 2, included: false },
    { orderItemId: second.indoorLine.id, productId: second.indoor.id, quantity: 1, included: true },
  ] }).expect(200);
  expect(removed.body).toMatchObject({ priceConfirmationPending: false, subtotalQar: 75 });

  // Substituting into an outdoor plant resets surcharge to 0 and requires confirmation.
  const third = await place(false);
  await execute(`DELETE FROM public."ProductCategory" WHERE "productId"=$1`, [third.plant.id]);
  await execute(`INSERT INTO public."ProductCategory" ("productId","categoryId") SELECT $1,"id" FROM public."Category" WHERE "slug"='trees'`, [third.plant.id]);
  const substituted = await third.admin.post(`${third.url}/accept-edited`).send({ items: [
    { orderItemId: third.outdoorLine.id, productId: third.plant.id, quantity: 1, included: true },
    { orderItemId: third.indoorLine.id, productId: third.plant.id, quantity: 1, included: true },
  ] }).expect(200);
  expect(substituted.body.priceConfirmationPending).toBe(true);
});
