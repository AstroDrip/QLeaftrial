import type { ProductRow } from "../src/lib/db-rows.js";
import { fixtureWriteRow } from "./sql-fixtures.js";
import { closePool } from "../src/lib/pg-pool.js";
import request from "supertest";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { loggedInAgent, resetDatabase, seededProduct, validOrder } from "./helpers";

beforeEach(resetDatabase);
afterAll(() => closePool());

it("accepts a reference after fee confirmation from the signed invoice without marking the order paid", async () => {
  vi.stubEnv("FAWRAN_RECIPIENT_NAME", "Fixture");
  vi.stubEnv("FAWRAN_RECIPIENT_IDENTIFIER", "fixture-only");
  try {
    const product = await seededProduct("house-plant");
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"priceQar\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[100,new Date(),product.id]);
    const app = request(createApp());
    const { body: placed } = await app.post("/api/v1/orders").set("Idempotency-Key", crypto.randomUUID())
      .send(validOrder({ paymentMethod: "FAWRAN", items: [{ productId: product.id, quantity: 1 }] })).expect(201);
    const admin = await loggedInAgent();
    const orderPath = `/api/v1/admin/orders/${placed.id}`;
    const { body } = await admin.get(orderPath).expect(200);
    const endpoint = `/api/v1/invoices/${placed.orderNumber}`;
    const token = body.invoiceToken;
    await app.post(`${endpoint}/transfer-reference?token=invalid`).send({ reference: "fixture" }).expect(404);
    await app.post(`${endpoint}/transfer-reference?token=${token}`).send({ reference: "fixture" }).expect(409);
    await admin.patch(`${orderPath}/delivery-fee`).send({ deliveryFeeQar: 15 }).expect(200);
    await app.post(`${endpoint}/transfer-reference?token=${token}`).send({ reference: "fixture" }).expect(204);
    await app.post(`${endpoint}/transfer-reference?token=${token}`).send({ reference: "fixture" }).expect(204);
    await app.post(`${endpoint}/transfer-reference?token=${token}`).send({ reference: "other" }).expect(409);
    const invoice = (await app.get(`${endpoint}?token=${token}`).expect(200)).body;
    expect(invoice).toMatchObject({ paymentStatus: "PENDING", transferReferenceSubmitted: true, canSubmitTransferReference: false });
    expect(invoice).not.toHaveProperty("transactionReference");
    await admin.patch(`${orderPath}/payment`).send({ paymentStatus: "PAID" }).expect(200);
  } finally {
    vi.unstubAllEnvs();
  }
});
