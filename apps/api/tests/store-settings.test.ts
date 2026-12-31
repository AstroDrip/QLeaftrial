import { first } from "../src/lib/db-query.js";
import type { AdminAuditLogRow, AdminUserRow, StoreSettingsRow, OrderRow, ProductRow } from "../src/lib/db-rows.js";
import { requireRow, fixtureWriteRow, fixtureCount } from "./sql-fixtures.js";
import { closePool } from "../src/lib/pg-pool.js";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { loggedInAgent, resetDatabase, seededProduct, validOrder } from "./helpers";

describe("storefront ordering settings", () => {
  beforeEach(resetDatabase);
  afterAll(() => closePool());

  it("defaults ordering to enabled and lets an admin update the setting", async () => {
    const publicSettings = await request(createApp()).get("/api/v1/storefront/settings");
    expect(publicSettings.status).toBe(200);
    expect(publicSettings.body).toEqual(expect.objectContaining({
      orderingEnabled: true,
      commercialRegistration: null,
    }));
    expect(publicSettings.body).not.toHaveProperty("deliveryFeeQar");
    expect(publicSettings.headers["cache-control"]).toBe("public, max-age=0, must-revalidate");
    expect(publicSettings.headers["vercel-cdn-cache-control"]).toContain("stale-while-revalidate");

    const anonymousUpdate = await request(createApp())
      .put("/api/v1/admin/storefront-settings")
      .send({ orderingEnabled: false });
    expect(anonymousUpdate.status).toBe(401);

    const admin = await loggedInAgent();
    const update = await admin
      .put("/api/v1/admin/storefront-settings")
      .send({
        orderingEnabled: false,
        commercialRegistration: "CR-12345",
        ecommerceLicense: "EC-67890",
        businessAddress: "Doha, Qatar",
        supportEmail: "support@example.qa",
        supportPhone: "+974 5555 5555",
      });
    expect(update.status).toBe(200);
    expect(update.body).toEqual(expect.objectContaining({
      orderingEnabled: false,
      commercialRegistration: "CR-12345",
      ecommerceLicense: "EC-67890",
      businessAddress: "Doha, Qatar",
      supportEmail: "support@example.qa",
    }));

    const audit = await requireRow<AdminAuditLogRow>("SELECT * FROM public.\"AdminAuditLog\" WHERE \"action\" IS NOT DISTINCT FROM $1 LIMIT 1",["store.settings"]);
    expect(audit.adminUserId).toBe((await requireRow<AdminUserRow>("SELECT * FROM public.\"AdminUser\" LIMIT 1",[])).id);
    expect(JSON.parse(audit.detail)).toMatchObject({ orderingEnabled: { from: true, to: false } });
    expect(audit.detail).not.toContain("support@example.qa");
    expect(audit.detail).not.toContain("+974");
    const reloaded = await request(createApp()).get("/api/v1/storefront/settings");
    expect(reloaded.body).toEqual(expect.objectContaining({ orderingEnabled: false }));
  });

  it("retains configured transfer details in successful business and ordering writes but rejects those details as input", async () => {
    vi.stubEnv("FAWRAN_RECIPIENT_NAME", "Fixture merchant");
    vi.stubEnv("FAWRAN_RECIPIENT_IDENTIFIER", "fixture-only");
    try {
      const admin = await loggedInAgent();
      const recipient = { name: "Fixture merchant", identifier: "fixture-only" };
      const initial = await admin.get("/api/v1/admin/storefront-settings");
      expect(initial.body.fawran).toEqual(recipient);
      const rejected = await admin.put("/api/v1/admin/storefront-settings").send({ commercialRegistration: "CR-123", fawran: recipient });
      expect(rejected.status).toBe(400);
      const saved = await admin.put("/api/v1/admin/storefront-settings").send({ commercialRegistration: "CR-123" });
      expect(saved.status).toBe(200);
      expect(saved.body).toMatchObject({ commercialRegistration: "CR-123", fawran: recipient });
      const toggled = await admin.put("/api/v1/admin/storefront-settings").send({ orderingEnabled: false });
      expect(toggled.status).toBe(200);
      expect(toggled.body).toMatchObject({ orderingEnabled: false, fawran: recipient });
      const reloaded = await admin.get("/api/v1/admin/storefront-settings");
      expect(reloaded.body).toMatchObject({ commercialRegistration: "CR-123", orderingEnabled: false, fawran: recipient });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("requires owner confirmation of the delivery charge even when older pages send a fee", async () => {
    const product = await seededProduct("house-plant");
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"priceQar\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[100,new Date(),product.id]);
    await fixtureWriteRow<StoreSettingsRow>("UPDATE public.\"StoreSettings\" SET \"deliveryFeeQar\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[20,new Date(),"storefront"]);

    const response = await request(createApp())
      .post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`)
      .send(validOrder({ deliveryFeeQar: 15, items: [{ productId: product.id, quantity: 1 }] }));

    expect(response.status).toBe(201);
    expect(response.body).toEqual(expect.objectContaining({ subtotalQar: product.priceQar, deliveryFeeQar: 0, deliveryChargePending: true }));
    expect(await first<OrderRow>("SELECT * FROM public.\"Order\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[response.body.id])).toMatchObject({ deliveryFeeQar: 0, deliveryChargePending: true });
  });

  it("no longer accepts a delivery charge in the business settings", async () => {
    const admin = await loggedInAgent();
    const response = await admin.put("/api/v1/admin/storefront-settings").send({ deliveryFeeQar: 15 });
    expect(response.status).toBe(400);
  });

  it("rejects new orders while ordering is disabled", async () => {
    const product = await seededProduct("house-plant");
    const admin = await loggedInAgent();
    await admin.put("/api/v1/admin/storefront-settings").send({ orderingEnabled: false });

    const response = await request(createApp())
      .post("/api/v1/orders").set("Idempotency-Key", `test-${crypto.randomUUID()}`)
      .send(validOrder({ items: [{ productId: product.id, quantity: 1 }] }));

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe("ORDERING_DISABLED");
    expect(await fixtureCount("SELECT count(*) FROM public.\"Order\"",[])).toBe(0);
  });
});
