import { failSqlOnce } from "./sql-faults.js";
import { closePool } from "../src/lib/pg-pool.js";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { isMissingSchema, requiredSchemaState } from "../src/lib/schema-check";

// A database behind the code (a migration not applied) must show up in /ready, not be discovered by customers.
describe("required schema in the readiness check", () => {
  afterAll(() => closePool());

  it("is current on a fully migrated database", async () => {
    expect(await requiredSchemaState()).toBe("current");
    const ready = await request(createApp()).get("/api/v1/ready").expect(200);
    expect(ready.body).toMatchObject({ status: "ready", database: "connected", schema: "current" });
  });

  it("answers 503 SCHEMA_OUTDATED when a required column is missing, without details", async () => {
    const fault=failSqlOnce(sql=>sql.includes('"leaseExpiresAt"'),Object.assign(new Error('missing column leaseExpiresAt'),{code:'42703'}));
    try {
      const ready = await request(createApp()).get("/api/v1/ready");
      expect(ready.status).toBe(503);
      expect(ready.body).toMatchObject({ status: "unavailable", schema: "outdated", error: { code: "SCHEMA_OUTDATED" } });
      expect(JSON.stringify(ready.body)).not.toContain("leaseExpiresAt");
    } finally {
      fault.restore();
    }
  });

  it("tells a missing table or column apart from other database errors", () => {
    expect(isMissingSchema({ code: "42P01" })).toBe(true);
    expect(isMissingSchema({ code: "42703" })).toBe(true);
    expect(isMissingSchema({code:"42703",message:"column requestFingerprint does not exist"})).toBe(true);
    expect(isMissingSchema({ code: "08006", message: "Can't reach database server" })).toBe(false);
    expect(isMissingSchema(new TypeError("x is not a function"))).toBe(false);
  });
});
