import type { ProductRow } from "../src/lib/db-rows.js";
import { requireRow } from "./sql-fixtures.js";
import { closePool } from "../src/lib/pg-pool.js";
import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { loggedInAgent, resetDatabase, seededProduct } from "./helpers";

// Admin changes only from the QLeaves site: a page on another site cannot use the admin's cookie to change things.
describe("same-origin check on admin and sign-in changes", () => {
  const originalEnvironment = {
    NODE_ENV: process.env.NODE_ENV,
    QLEAVES_STAGING: process.env.QLEAVES_STAGING,
    ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
  };
  beforeEach(resetDatabase);
  afterEach(() => {
    for (const [key, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  afterAll(() => closePool());

  it("refuses an admin change sent from another site, and allows the QLeaves site, localhost in development and scripts", async () => {
    const product = await seededProduct("snake-plant");
    const agent = await loggedInAgent();
    const patch = (headers: Record<string, string>) => {
      let call = agent.patch(`/api/v1/admin/products/${product.id}`);
      for (const [key, value] of Object.entries(headers)) call = call.set(key, value);
      return call.send({ priceQar: 215 });
    };

    const foreign = await patch({ Origin: "https://evil.example" });
    expect(foreign.status).toBe(403);
    expect(foreign.body.error.code).toBe("FORBIDDEN_ORIGIN");
    expect((await patch({ Referer: "https://evil.example/page" })).status).toBe(403);
    expect((await patch({ Origin: "null" })).status).toBe(403);

    expect((await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1", [product.id])).priceQar).toBe(product.priceQar);
    expect((await patch({ Origin: "https://qleaves.qa" })).status).toBe(200);
    expect((await patch({ Origin: "http://localhost:5173" })).status).toBe(200);
    expect((await patch({})).status).toBe(200);
    expect((await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1", [product.id])).priceQar).toBe(215);
  });

  it("does not trust localhost in production, but trusts the site's own host", async () => {
    process.env.NODE_ENV = "production";
    const app = createApp();
    const fromLocalhost = await request(app).post("/api/v1/auth/logout").set("Origin", "http://localhost:5173").set("Host", "qleaves.qa");
    expect(fromLocalhost.status).toBe(403);
    const ownHost = await request(app).post("/api/v1/auth/logout").set("Origin", "https://preview-abc.vercel.app").set("X-Forwarded-Host", "preview-abc.vercel.app");
    expect(ownHost.status).not.toBe(403);
  });

  it("does not implicitly trust production origins from Render staging", async () => {
    process.env.NODE_ENV = "production";
    process.env.QLEAVES_STAGING = "1";
    process.env.ALLOWED_ORIGINS = "https://qleaves-staging-web.onrender.com";
    const app = createApp();
    const path = "/api/v1/auth/staging-origin-probe";
    const staging = await request(app).post(path).set("Origin", "https://qleaves-staging-web.onrender.com");
    const production = await request(app).post(path).set("Origin", "https://qleaves.qa");
    expect(staging.status).not.toBe(403);
    expect(production.status).toBe(403);
  });

  it("leaves reading and public routes alone", async () => {
    const product = await seededProduct("snake-plant");
    expect((await request(createApp()).get(`/api/v1/products/${product.slug}`).set("Origin", "https://evil.example")).status).toBe(200);
    const agent = await loggedInAgent();
    expect((await agent.get("/api/v1/admin/products").set("Origin", "https://evil.example")).status).toBe(200);
  });
});
