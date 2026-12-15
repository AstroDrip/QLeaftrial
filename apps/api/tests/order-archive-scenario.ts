import { rows } from "../src/lib/db-query.js";
import type { ProductRow, OrderRow, AdminAuditLogRow } from "../src/lib/db-rows.js";
import { fixtureWriteRow } from "./sql-fixtures.js";
import request from "supertest";
import { expect } from "vitest";
import { createApp } from "../src/app";
import { listOrders } from "../src/modules/orders/order.service";
import { qualifiesForSheet, orderToRow } from "../src/modules/sheets/order-sheet";
import { loggedInAgent, seededProduct, validOrder } from "./helpers";

// Shared scenario: both SQLite and the production PostgreSQL provider must retain the financial record.
export async function verifyPaidOrderArchive() {
  const app = createApp();
  const product = await seededProduct("house-plant");
  await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"priceQar\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[100,new Date(),product.id]);
  const admin = await loggedInAgent();
  const { body: order } = await request(app).post("/api/v1/orders").set("Idempotency-Key", `archive-${crypto.randomUUID()}`)
    .send(validOrder({ items: [{ productId: product.id, quantity: 2 }] })).expect(201);
  const path = `/api/v1/admin/orders/${order.id}`;
  await request(app).patch(`${path}/archive`).send({ archived: true }).expect(401);
  await admin.patch(`${path}/archive`).send({ archived: true }).expect(409);
  await admin.patch(`${path}/archive`).send({ archived: "true" }).expect(400);
  await admin.patch(`${path}/delivery-fee`).send({ deliveryFeeQar: 10 }).expect(200);
  await admin.patch(`${path}/status`).send({ status: "CONFIRMED" }).expect(200);
  await admin.patch(`${path}/status`).send({ status: "DELIVERED" }).expect(200);
  await admin.patch(`${path}/archive`).send({ archived: true }).expect(409);
  await admin.patch(`${path}/payment`).send({ paymentStatus: "PAID" }).expect(200);
  // Simulate an already synced row without contacting Google.
  await fixtureWriteRow<OrderRow>("UPDATE public.\"Order\" SET \"sheetSyncedAt\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[new Date("2026-12-11T00:00:00Z"),new Date(),order.id]);
  const { body: before } = await admin.get(path).expect(200);
  const { body: salesBefore } = await admin.get("/api/v1/admin/sales").expect(200);
  const { body: invoicesBefore } = await admin.get("/api/v1/admin/invoices?page=1").expect(200);
  const originalSheetRow = orderToRow(before);
  const { body: archived } = await admin.patch(`${path}/archive`).send({ archived: true }).expect(200);
  expect(archived.archivedAt).toEqual(expect.any(String));
  expect(archived).toMatchObject({ status: "DELIVERED", paymentStatus: "PAID", paymentVerifiedAt: before.paymentVerifiedAt,
    paymentVerifiedBy: before.paymentVerifiedBy, transactionReference: before.transactionReference, sheetSyncedAt: before.sheetSyncedAt,
    subtotalQar: before.subtotalQar, deliveryFeeQar: before.deliveryFeeQar, items: before.items });
  expect(archived.invoiceToken).toBe(before.invoiceToken);
  await admin.patch(`${path}/archive`).send({ archived: true }).expect(200);
  const active = (await admin.get("/api/v1/admin/orders?page=1&tab=DELIVERED").expect(200)).body;
  expect(active.items).toEqual([]);
  expect(active.counts.DELIVERED).toBe(0);
  expect((await admin.get("/api/v1/admin/orders?page=1&tab=DELIVERED&archive=archived").expect(200)).body.items).toMatchObject([{ id: order.id }]);
  expect((await admin.get("/api/v1/admin/orders").expect(200)).body.items).toEqual([]);
  await admin.get("/api/v1/admin/orders?page=1&tab=PENDING&archive=archived").expect(400);
  const invoicesAfter = (await admin.get("/api/v1/admin/invoices?page=1").expect(200)).body;
  expect(invoicesAfter.totals).toEqual(invoicesBefore.totals);
  expect(invoicesAfter.items).toMatchObject([{ id: order.id, paymentStatus: "PAID" }]);
  expect((await admin.get("/api/v1/admin/sales").expect(200)).body).toEqual(salesBefore);
  await request(app).get(`/api/v1/invoices/${order.orderNumber}?token=${before.invoiceToken}`).expect(200);
  const sheetOrders = await listOrders(true);
  expect(sheetOrders).toHaveLength(1);
  expect(qualifiesForSheet(sheetOrders[0])).toBe(true);
  expect(orderToRow(sheetOrders[0])).toEqual(originalSheetRow);
  expect(await listOrders()).toEqual([]);
  await admin.delete(path).expect(409);
  await admin.patch(`${path}/payment`).send({ paymentStatus: "PENDING" }).expect(409);
  await admin.patch(`${path}/status`).send({ status: "PENDING" }).expect(409);
  const { body: restored } = await admin.patch(`${path}/archive`).send({ archived: false }).expect(200);
  expect(restored).toMatchObject({ archivedAt: null, status: "DELIVERED", paymentStatus: "PAID", sheetSyncedAt: before.sheetSyncedAt });
  expect((await admin.get("/api/v1/admin/orders?page=1&tab=DELIVERED").expect(200)).body.items).toMatchObject([{ id: order.id }]);
  const reopened = (await admin.patch(`${path}/status`).send({ status: "PENDING" }).expect(200)).body;
  expect(reopened).toMatchObject({ status: "PENDING", paymentStatus: "PAID", paymentVerifiedAt: before.paymentVerifiedAt, invoiceToken: before.invoiceToken });
  expect(qualifiesForSheet(reopened)).toBe(false);
  expect((await admin.get("/api/v1/admin/sales").expect(200)).body).not.toEqual(salesBefore);
  await request(app).get(`/api/v1/invoices/${order.orderNumber}?token=${before.invoiceToken}`).expect(200);
  await admin.patch(`${path}/status`).send({ status: "DELIVERED" }).expect(200);
  await admin.patch(`${path}/payment`).send({ paymentStatus: "PENDING" }).expect(200);
  // Even without a Sheet timestamp, the paid history must prohibit deleting this order.
  await fixtureWriteRow<OrderRow>("UPDATE public.\"Order\" SET \"sheetSyncedAt\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[null,new Date(),order.id]);
  await admin.delete(path).expect(409);
  expect((await admin.get(path).expect(200)).body.hasFinancialHistory).toBe(true);
  await admin.patch(`${path}/payment`).send({ paymentStatus: "PAID" }).expect(200);
  expect((await admin.get("/api/v1/admin/sales").expect(200)).body).toEqual(salesBefore);
  const logs = await rows<AdminAuditLogRow>("SELECT * FROM public.\"AdminAuditLog\" WHERE \"orderId\" IS NOT DISTINCT FROM $1 AND \"action\"=ANY($2::text[])",[order.id,["order.archive", "order.unarchive"]]);
  expect(logs.map(entry => entry.action).sort()).toEqual(["order.archive", "order.unarchive"]);
  expect(logs.every(entry => Boolean(entry.adminUserId))).toBe(true);
}
