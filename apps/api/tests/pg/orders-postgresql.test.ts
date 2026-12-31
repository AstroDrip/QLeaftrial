import { rows } from "../../src/lib/db-query.js";
import type { OrderItemRow, OrderRow, ProductRow, AdminAuditLogRow } from "../../src/lib/db-rows.js";
import { fixtureCount, requireRow, attachAll, withItems, attachOne, fixtureWriteRow, fixtureWrite } from "../sql-fixtures.js";
import { closePool } from "../../src/lib/pg-pool.js";
import pg from "pg";
import { withSheetWrite } from "../../src/modules/sheets/sheet-write-lock";
import { verifyPaidOrderArchive } from "../order-archive-scenario";
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app";
import { clearOrderRateLimit } from "../../src/modules/orders/order-rate-limit";
import { loggedInAgent, resetDatabase, seededProduct, validOrder } from "../helpers";
import { PG_TEST_URL } from "./global-setup";
import { processOutbox } from "../../src/modules/notifications/outbox";
import { settleBackgroundWork } from "../../src/lib/after-response";

// The order rules on a real PostgreSQL, where requests really run at the same time on separate connections.
const expectedMigrations = readdirSync(new URL("../../database/postgresql/migrations/", import.meta.url), { withFileTypes: true })
  .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
const inventoryRemoval = "9i_remove_reseller_inventory";

describe("orders on PostgreSQL", () => {
  beforeEach(async () => {
    await settleBackgroundWork();
    await resetDatabase();
    await clearOrderRateLimit();
  });
  afterAll(async () => {
    await settleBackgroundWork();
    await closePool();
  });

  const app = createApp();
  const place = (body: unknown, key: string) => request(app).post("/api/v1/orders").set("Idempotency-Key", key).send(body as object);

  it("archives paid delivered orders without losing invoices, sales or Sheets eligibility", verifyPaidOrderArchive);

  it("refuses a competing sheet writer and releases the lock", async () => {
    const other = new pg.Client({ connectionString: PG_TEST_URL });
    await other.connect();
    try {
      await other.query("BEGIN");
      await other.query("SELECT pg_advisory_xact_lock(20812, 81209)");
      await expect(withSheetWrite(async () => "written")).rejects.toMatchObject({ code: "SHEETS_BUSY" });
      await other.query("ROLLBACK");
      await expect(withSheetWrite(async () => "written")).resolves.toBe("written");
    } finally { await other.end(); }
  });

  it("runs on PostgreSQL 17 with every current migration and the inventoryless schema", async () => {
    const [{ version }] = await rows<{ version: string }>("select version()");
    expect(version).toMatch(/^PostgreSQL 17\./);
    expect(process.env.DB_POOL_MAX).toBe("5");
    const migrations = await rows<{ migration_name: string }>(
      'select migration_name from "qleaves_schema_migrations" where finished_at is not null and rolled_back_at is null',
    );
    expect(expectedMigrations).toContain(inventoryRemoval);
    expect(migrations.map((row) => row.migration_name).sort()).toEqual(expectedMigrations);
    const [schema] = await rows<{ inventory: string | null; movements: string | null }>(
      `select to_regclass('public."Inventory"')::text as inventory, to_regclass('public."InventoryMovement"')::text as movements`,
    );
    expect(schema).toEqual({ inventory: null, movements: null });
    const columns = await rows<{ column_name: string }>(
      `select column_name::text as column_name from information_schema.columns where table_schema='public' and table_name='OrderItem' and column_name in ('reservedQuantity', 'fulfilledQuantity')`,
    );
    expect(columns).toEqual([]);
    const statuses = await rows<{ status: string }>(
      `select unnest(enum_range(null::public."OrderStatus"))::text as status`,
    );
    expect(statuses.map((row) => row.status)).toEqual(["PENDING", "CONFIRMED", "DELIVERED", "CANCELLED"]);
  });

  it("creates exactly one order when the same key arrives many times at once", async () => {
    const product = await seededProduct("house-plant");
    const body = validOrder({ items: [{ productId: product.id, quantity: 2 }] });
    const responses = await Promise.all(Array.from({ length: 12 }, () => place(body, "pg-same-key-00000001")));
    // Requests that all arrive before the first has saved each count towards the limit on new orders, so a burst
    // larger than that limit gets some "try again later" (429) answers. Those are retried with the same key.
    for (const response of responses) expect([200, 201, 429]).toContain(response.status);
    expect(responses.filter((response) => response.status === 201)).toHaveLength(1);
    expect(new Set(responses.filter((response) => response.status < 300).map((response) => response.body.orderNumber)).size).toBe(1);
    const retried = await place(body, "pg-same-key-00000001");
    expect(retried.status).toBe(200);
    expect(retried.body.orderNumber).toBe(responses.find((response) => response.status === 201)!.body.orderNumber);
    expect(await fixtureCount("SELECT count(*) FROM public.\"Order\"",[])).toBe(1);
    expect(await rows<OrderItemRow>("SELECT * FROM public.\"OrderItem\"",[])).toMatchObject([
      { productId: product.id, quantity: 2, unitPriceQar: product.priceQar, sku: product.sku },
    ]);
    expect(await requireRow<OrderRow>("SELECT * FROM public.\"Order\" LIMIT 1",[])).toMatchObject({ subtotalQar: product.priceQar * 2, deliveryChargePending: product.priceQar * 2 < 150 });
    // And exactly one email job and one sheet job for it.
    expect(await fixtureCount("SELECT count(*) FROM public.\"NotificationOutbox\" WHERE \"eventType\" IS NOT DISTINCT FROM $1",["ORDER_CREATED"])).toBe(1);
    expect(await fixtureCount("SELECT count(*) FROM public.\"NotificationOutbox\" WHERE \"eventType\" IS NOT DISTINCT FROM $1",["SHEET_SYNC"])).toBe(1);
  });

  it("accepts concurrent orders for the same priced product without inventory allocation", async () => {
    const product = await seededProduct("house-plant");
    const body = validOrder({ items: [{ productId: product.id, quantity: 1 }] });
    // Ten new requests are within the per-client order rate limit.
    const responses = await Promise.all(Array.from({ length: 10 }, (_, index) => place(body, `pg-shared-product-${String(index).padStart(6, "0")}`)));
    expect(responses.map((response) => response.status)).toEqual(Array(10).fill(201));
    expect(new Set(responses.map((response) => response.body.id)).size).toBe(10);
    expect(new Set(responses.map((response) => response.body.orderNumber)).size).toBe(10);
    const admin = await loggedInAgent();
    const accepted = await Promise.all(responses.map((response) =>
      admin.patch(`/api/v1/admin/orders/${response.body.id}/status`).send({ status: "CONFIRMED" })));
    expect(accepted.map((response) => response.status)).toEqual(Array(10).fill(200));
    const orders = await attachAll(rows<OrderRow>("SELECT * FROM public.\"Order\"",[]),withItems);
    expect(orders).toHaveLength(10);
    for (const order of orders) {
      expect(order).toMatchObject({ status: "CONFIRMED", subtotalQar: product.priceQar, deliveryChargePending: product.priceQar < 150, paymentStatus: "PENDING" });
      expect(order.items).toMatchObject([{ productId: product.id, quantity: 1, unitPriceQar: product.priceQar, sku: product.sku }]);
    }
    expect(await fixtureCount("SELECT count(*) FROM public.\"AdminAuditLog\" WHERE \"action\" IS NOT DISTINCT FROM $1",["order.status"])).toBe(10);
  });

  it("does not deadlock when two baskets hold the same plants in opposite order", async () => {
    const a = await seededProduct("house-plant");
    const b = await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",["snake-plant"]);
    const responses = await Promise.all(Array.from({ length: 10 }, (_, index) => place(
      validOrder({ items: index % 2 ? [{ productId: a.id, quantity: 1 }, { productId: b.id, quantity: 1 }] : [{ productId: b.id, quantity: 1 }, { productId: a.id, quantity: 1 }] }),
      `pg-opposite-order-${String(index).padStart(4, "0")}`,
    )));
    expect(responses.map((response) => response.status)).toEqual(Array(10).fill(201));
    const admin = await loggedInAgent();
    const accepted = await Promise.all(responses.map((response) =>
      admin.patch(`/api/v1/admin/orders/${response.body.id}/status`).send({ status: "CONFIRMED" })));
    expect(accepted.every((response) => response.status === 200)).toBe(true);
    const orders = await attachAll(rows<OrderRow>("SELECT * FROM public.\"Order\"",[]),withItems);
    expect(orders).toHaveLength(10);
    for (const order of orders) {
      expect(order).toMatchObject({ status: "CONFIRMED", subtotalQar: a.priceQar + b.priceQar });
      expect(order.items).toHaveLength(2);
      expect(order.items).toEqual(expect.arrayContaining([
        expect.objectContaining({ productId: a.id, quantity: 1, unitPriceQar: a.priceQar, sku: a.sku }),
        expect.objectContaining({ productId: b.id, quantity: 1, unitPriceQar: b.priceQar, sku: b.sku }),
      ]));
    }
  });

  it("refuses the same key with a different order, even when both arrive together", async () => {
    const product = await seededProduct("house-plant");
    const one = validOrder({ items: [{ productId: product.id, quantity: 1 }] });
    const two = validOrder({ items: [{ productId: product.id, quantity: 3 }] });
    const responses = await Promise.all([place(one, "pg-key-reuse-0000001"), place(two, "pg-key-reuse-0000001"), place(one, "pg-key-reuse-0000001"), place(two, "pg-key-reuse-0000001")]);
    const statuses = responses.map((response) => response.status).sort();
    expect(statuses.filter((status) => status === 201)).toHaveLength(1);
    expect(statuses.every((status) => [200, 201, 409].includes(status))).toBe(true);
    const order = await attachOne(requireRow<OrderRow>("SELECT * FROM public.\"Order\" LIMIT 1",[]),withItems);
    expect(await fixtureCount("SELECT count(*) FROM public.\"Order\"",[])).toBe(1);
    expect(order.items).toHaveLength(1);
    const created = responses.find((response) => response.status === 201)!;
    const winningQuantity = created.body.items[0].quantity;
    expect([1, 3]).toContain(winningQuantity);
    expect(order.items[0]).toMatchObject({ productId: product.id, quantity: winningQuantity, unitPriceQar: product.priceQar, sku: product.sku });
    expect(order.subtotalQar).toBe(product.priceQar * winningQuantity);
    expect(statuses).toContain(409);
    for (const response of responses.filter((r) => r.status === 409)) expect(response.body.error.code).toBe("IDEMPOTENCY_KEY_REUSED");
  });

  it("records one decline, preserves order lines and never records payment after decline under simultaneous admin actions", async () => {
    const product = await seededProduct("house-plant");
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"priceQar\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[200,new Date(),product.id]);
    const admin = await loggedInAgent();
    for (let round = 0; round < 5; round += 1) {
      const placed = await place(validOrder({ items: [{ productId: product.id, quantity: 2 }] }), `pg-admin-race-${round}00000`);
      expect(placed.status).toBe(201);
      const path = `/api/v1/admin/orders/${placed.body.id}`;
      // Exercise a real payment/decline race, not a payment that is always blocked by an unconfirmed delivery charge.
      await admin.patch(`${path}/delivery-fee`).send({ deliveryFeeQar: 0 }).expect(200);
      const before = await rows<OrderItemRow>("SELECT * FROM public.\"OrderItem\" WHERE \"orderId\" IS NOT DISTINCT FROM $1 ORDER BY \"id\" ASC",[placed.body.id]);
      expect(before).toMatchObject([{ productId: product.id, quantity: 2, unitPriceQar: 200, sku: product.sku }]);
      const [declineA, declineB, payment] = await Promise.all([
        admin.patch(`${path}/status`).send({ status: "declined" }),
        admin.patch(`${path}/status`).send({ status: "declined" }),
        admin.patch(`${path}/payment`).send({ paymentStatus: "PAID" }),
      ]);
      for (const response of [declineA, declineB, payment]) expect([200, 409]).toContain(response.status);
      expect([declineA.status, declineB.status]).toContain(200);
      const order = await requireRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[placed.body.id]);
      expect(order).toMatchObject({ status: "CANCELLED", subtotalQar: 400, deliveryFeeQar: 0, deliveryChargePending: false });
      expect(await rows<OrderItemRow>("SELECT * FROM public.\"OrderItem\" WHERE \"orderId\" IS NOT DISTINCT FROM $1 ORDER BY \"id\" ASC",[order.id])).toEqual(before);
      const entries = await rows<AdminAuditLogRow>("SELECT * FROM public.\"AdminAuditLog\" WHERE \"orderId\" IS NOT DISTINCT FROM $1",[order.id]);
      const declines = entries.filter((entry) => entry.action === "order.status");
      const payments = entries.filter((entry) => entry.action === "order.payment");
      expect(declines).toHaveLength(1);
      expect(JSON.parse(declines[0].detail)).toMatchObject({ from: "PENDING", to: "CANCELLED" });
      if (payment.status === 200) {
        expect(payments).toHaveLength(1);
        expect(JSON.parse(payments[0].detail)).toMatchObject({ from: "PENDING", to: "PAID" });
        expect(order.paymentStatus).toBe("PAID");
        expect(order.refundRequiredAt).toBeInstanceOf(Date);
        expect(JSON.parse(declines[0].detail)).toMatchObject({ refundFollowUp: "REQUIRED" });
      } else {
        expect(payments).toHaveLength(0);
        expect(order.paymentStatus).toBe("PENDING");
        expect(order.refundRequiredAt).toBeNull();
      }
      // PostgreSQL's now() uses the transaction start time, not the commit order. Check the actual closed-order guard
      // and refund/audit outcome instead of assuming timestamps sort concurrent writes in serialization order.
      const latePayment = await admin.patch(`${path}/payment`).send({ paymentStatus: "PAID" });
      expect(latePayment.status).toBe(order.paymentStatus === "PAID" ? 200 : 409);
      expect(await fixtureCount("SELECT count(*) FROM public.\"AdminAuditLog\" WHERE \"orderId\" IS NOT DISTINCT FROM $1 AND \"action\" IS NOT DISTINCT FROM $2",[order.id,"order.payment"])).toBe(payments.length);
    }
  });

  it("restores a paid declined order only with explicit funds-held confirmation, retaining payment and preventing deletion", async () => {
    const product = await seededProduct("house-plant");
    const placed = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", crypto.randomUUID())
      .send(validOrder({ items: [{ productId: product.id, quantity: 2 }] })).expect(201);
    const admin = await loggedInAgent();
    const path = `/api/v1/admin/orders/${placed.body.id}`;
    await admin.patch(`${path}/delivery-fee`).send({ deliveryFeeQar: 10 }).expect(200);
    await admin.patch(`${path}/status`).send({ status: "CONFIRMED" }).expect(200);
    await admin.patch(`${path}/payment`).send({ paymentStatus: "PAID" }).expect(200);
    await admin.patch(`${path}/status`).send({ status: "CANCELLED" }).expect(200);
    const declined = await attachOne(requireRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[placed.body.id]),withItems);
    expect(declined.refundRequiredAt).not.toBeNull();
    await admin.post(`${path}/restore`).expect(409);
    await admin.delete(path).expect(409);
    await admin.post(`${path}/restore`).send({ keepPayment: true }).expect(200);
    const restored = await attachOne(requireRow<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[placed.body.id]),withItems);
    expect(restored).toMatchObject({ status: "PENDING", paymentStatus: "PAID", paymentVerifiedAt: declined.paymentVerifiedAt, paymentVerifiedBy: declined.paymentVerifiedBy, transactionReference: declined.transactionReference, refundRequiredAt: null, deliveryFeeQar: declined.deliveryFeeQar, subtotalQar: declined.subtotalQar });
    expect(restored.items).toEqual(declined.items);
    const audit = await rows<AdminAuditLogRow>("SELECT * FROM public.\"AdminAuditLog\" WHERE \"orderId\" IS NOT DISTINCT FROM $1 AND \"action\" IS NOT DISTINCT FROM $2",[restored.id,"order.status"]);
    expect(audit.map(row => JSON.parse(row.detail))).toContainEqual(expect.objectContaining({ restored: true, paymentRetained: true, refundFollowUp: "WITHDRAWN_ORDER_RESTORED" }));
    await admin.patch(`${path}/status`).send({ status: "CONFIRMED" }).expect(200);
    await admin.patch(`${path}/status`).send({ status: "PENDING" }).expect(200);
    await admin.patch(`${path}/status`).send({ status: "CANCELLED" }).expect(200);
    await admin.delete(path).expect(409);
  });

  it("stops a release missing the inventory-removal migration and passes an up-to-date one", async () => {
    const script = fileURLToPath(new URL("../../scripts/check-migrations.mjs", import.meta.url));
    const run = () => {
      try {
        return { code: 0, out: execFileSync(process.execPath, [script], { env: { ...process.env, QLEAVES_DATABASE_PROVIDER: "postgresql", DATABASE_URL: PG_TEST_URL, DIRECT_URL: PG_TEST_URL }, encoding: "utf8", stdio: "pipe" }) };
      } catch (error) {
        const failure = error as { status: number; stdout: string; stderr: string };
        return { code: failure.status, out: `${failure.stdout}${failure.stderr}` };
      }
    };
    expect(run()).toMatchObject({ code: 0, out: expect.stringContaining(`all ${expectedMigrations.length} migrations are applied`) });
    // Change only the migration-history marker on the disposable database, never the real schema or a production row.
    try {
      const affected = await fixtureWrite('update "qleaves_schema_migrations" set rolled_back_at=now() where migration_name=$1 and rolled_back_at is null',[inventoryRemoval]);
      expect(affected).toBe(1);
      const behind = run();
      expect(behind.code).toBe(1);
      expect(behind.out).toContain(inventoryRemoval);
      expect(behind.out).not.toContain("postgres:postgres");
    } finally {
      await fixtureWrite('update "qleaves_schema_migrations" set rolled_back_at=null where migration_name=$1',[inventoryRemoval]);
    }
    expect(run()).toMatchObject({ code: 0, out: expect.stringContaining(`all ${expectedMigrations.length} migrations are applied`) });
  });

  it("sends each email once when several workers run at the same time on separate connections", async () => {
    const product = await seededProduct("house-plant");
    // Orders placed while email was not set up: their jobs are waiting.
    for (let index = 0; index < 6; index += 1) await place(validOrder({ items: [{ productId: product.id, quantity: 1 }] }), `pg-worker-order-${index}00000`);
    await settleBackgroundWork();
    await fixtureWrite("UPDATE public.\"NotificationOutbox\" SET \"status\"=$1,\"nextAttemptAt\"=$2,\"updatedAt\"=$3 WHERE \"eventType\" IS NOT DISTINCT FROM $4",["PENDING",new Date(Date.now() - 1000),new Date(),"ORDER_CREATED"]);
    process.env.EMAIL_PROVIDER_API_KEY = "re_test_key_not_a_real_key";
    process.env.ORDER_NOTIFICATION_EMAIL = "delivered@resend.dev";
    const sentKeys: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      sentKeys.push((init?.headers as Record<string, string>)["Idempotency-Key"]);
      await new Promise((resolve) => setTimeout(resolve, 30));
      return new Response(JSON.stringify({ id: "email" }), { status: 200 });
    }));
    try {
      await Promise.all(Array.from({ length: 5 }, () => processOutbox({ limit: 20 })));
    } finally {
      vi.unstubAllGlobals();
      process.env.EMAIL_PROVIDER_API_KEY = "";
      process.env.ORDER_NOTIFICATION_EMAIL = "";
    }
    expect(sentKeys).toHaveLength(6);
    expect(new Set(sentKeys).size).toBe(6);
    expect(await fixtureCount("SELECT count(*) FROM public.\"NotificationOutbox\" WHERE \"eventType\" IS NOT DISTINCT FROM $1 AND \"status\" IS NOT DISTINCT FROM $2",["ORDER_CREATED","SENT"])).toBe(6);
  });
});
