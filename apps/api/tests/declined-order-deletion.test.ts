import { execute } from "../src/lib/db-query.js";
import { closePool } from "../src/lib/pg-pool.js";
import { fixtureCount } from "./sql-fixtures.js";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { loggedInAgent, resetDatabase, seededProduct, validOrder } from "./helpers";

describe("deleting declined orders", () => {
  beforeEach(resetDatabase);
  afterAll(() => closePool());

  async function order() {
    const product = await seededProduct("house-plant");
    const created = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`).send(validOrder({ items: [{ productId: product.id, quantity: 1 }] }));
    const agent = await loggedInAgent();
    const patch = async (path: string, body: object) => expect((await agent.patch(`/api/v1/admin/orders/${created.body.id}/${path}`).send(body)).status).toBe(200);
    await patch("delivery-fee", { deliveryFeeQar: 0 });
    return { id: created.body.id as string, agent, patch };
  }
  const exists = (id: string) => fixtureCount('SELECT count(*) FROM public."Order" WHERE "id"=$1', [id]);

  it("deletes an order marked paid by mistake, corrected, then declined, and keeps its audit trail", async () => {
    const { id, agent, patch } = await order();
    await patch("payment", { paymentStatus: "PAID" });
    await patch("payment", { paymentStatus: "PENDING" });
    await patch("status", { status: "declined" });

    expect((await agent.get(`/api/v1/admin/orders/${id}`)).body.hasFinancialHistory).toBe(false);
    expect((await agent.get("/api/v1/admin/orders/clear-count?tab=CANCELLED")).body.count).toBe(1);
    expect((await agent.delete(`/api/v1/admin/orders/${id}`)).status).toBe(204);
    expect(await exists(id)).toBe(0);
    expect(await fixtureCount('SELECT count(*) FROM public."AdminAuditLog" WHERE "orderId"=$1 AND "action"=\'order.payment\'', [id])).toBe(2);
  });

  it("clears a declined order whose sheet row was already reconciled", async () => {
    const { id, agent, patch } = await order();
    await patch("status", { status: "declined" });
    await execute('UPDATE public."Order" SET "sheetSyncedAt"=$1 WHERE "id"=$2', [new Date(), id]);
    await execute('UPDATE public."NotificationOutbox" SET "status"=\'SENT\' WHERE "orderId"=$1', [id]);

    expect((await agent.post("/api/v1/admin/orders/clear-tab").send({ tab: "CANCELLED" })).body).toEqual({ deleted: 1 });
    expect(await exists(id)).toBe(0);
  });

  it.each(["PENDING", "SENDING", "FAILED", "DISABLED"])("keeps a once-synced declined order while its sheet update is %s", async (status) => {
    const { id, agent, patch } = await order();
    await patch("payment", { paymentStatus: "PAID" });
    await patch("payment", { paymentStatus: "PENDING" });
    await patch("status", { status: "declined" });
    await execute('UPDATE public."Order" SET "sheetSyncedAt"=$1 WHERE "id"=$2', [new Date(), id]);
    await execute('UPDATE public."NotificationOutbox" SET "status"=$1 WHERE "orderId"=$2 AND "eventType"=\'SHEET_SYNC\'', [status, id]);

    expect((await agent.delete(`/api/v1/admin/orders/${id}`)).status).toBe(409);
    expect(await exists(id)).toBe(1);
  });

  it("keeps a declined order that still holds money", async () => {
    const { id, agent, patch } = await order();
    await patch("payment", { paymentStatus: "PAID" });
    await patch("status", { status: "declined" });

    expect((await agent.delete(`/api/v1/admin/orders/${id}`)).status).toBe(409);
    expect(await exists(id)).toBe(1);
  });

  it("still keeps a completed order that has any payment history", async () => {
    const { id, agent, patch } = await order();
    await patch("payment", { paymentStatus: "PAID" });
    await patch("payment", { paymentStatus: "PENDING" });
    await patch("status", { status: "completed" });

    expect((await agent.delete(`/api/v1/admin/orders/${id}`)).status).toBe(409);
    expect(await exists(id)).toBe(1);
  });
});
