import { failSqlOnce } from "./sql-faults.js";
import request from "supertest";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { seedDatabase } from "../scripts/seed";
import { createApp } from "../src/app";

describe("GET /api/v1/health", () => {
  beforeAll(() => seedDatabase());

  it("reports that the API is ready", async () => {
    const response = await request(createApp())
      .get("/api/v1/health")
      .set("X-Request-Id", "health_check-123");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok" });
    expect(response.headers["x-request-id"]).toBe("health_check-123");
  });

  it("marks every response noindex in explicit Render staging mode", async () => {
    vi.stubEnv("QLEAVES_STAGING", "1");
    try {
      const response = await request(createApp()).get("/api/v1/health");
      expect(response.headers["x-robots-tag"]).toBe("noindex, nofollow");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("checks that the application schema is reachable", async () => {
    const response = await request(createApp()).get("/api/v1/ready");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: "ready",
      database: "connected",
      schema: "current",
    });
  });

  it("replaces untrusted request IDs with a generated UUID", async () => {
    const response = await request(createApp())
      .get("/api/v1/health")
      .set("X-Request-Id", "invalid request id with spaces");

    expect(response.headers["x-request-id"]).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
  it("returns 503 when the database check fails", async () => {
    const countSpy = failSqlOnce(sql => sql.includes('public."Order"'), Object.assign(new Error("Connection terminated"),{code:"08006"}));

    const response = await request(createApp())
      .get("/api/v1/ready")
      .set("X-Request-Id", "ready-fail-123");

    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      status: "unavailable",
      database: "disconnected",
      error: {
        code: "DATABASE_UNAVAILABLE",
        message: "Database connection failed",
        requestId: "ready-fail-123",
      },
    });

    countSpy.restore();
  });
});

