import { fixtureWrite } from "./sql-fixtures.js";
import { closePool } from "../src/lib/pg-pool.js";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { seedDatabase } from "../scripts/seed";
import { createApp } from "../src/app";
import { clearLoginAttempts } from "../src/modules/auth/login-rate-limit";

describe("password-only admin authentication", () => {
  beforeEach(async () => {
    await clearLoginAttempts();
    await fixtureWrite("DELETE FROM public.\"Session\"",[]);
    await fixtureWrite("DELETE FROM public.\"OrderItem\"",[]);
    await fixtureWrite("DELETE FROM public.\"Order\"",[]);
    await fixtureWrite("DELETE FROM public.\"Product\"",[]);
    await fixtureWrite("DELETE FROM public.\"AdminUser\"",[]);
    await seedDatabase();
  });

  afterAll(() => closePool());

  it("logs in with only a password and never exposes credentials", async () => {
    const response = await request(createApp())
      .post("/api/v1/auth/login")
      .send({ password: process.env.QLEAVES_ADMIN_SEED_PASSWORD });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      authenticated: true,
      admin: { name: "QLeaves Development Admin" },
    });
    expect(JSON.stringify(response.body)).not.toContain("taimuomar");
    expect(JSON.stringify(response.body)).not.toContain("admin@qleaves.local");
    expect(response.headers["set-cookie"]?.[0]).toContain(
      "Path=/; HttpOnly; SameSite=Lax",
    );
  });

  it("rejects an incorrect password with the public error shape", async () => {
    const response = await request(createApp())
      .post("/api/v1/auth/login")
      .send({ password: "incorrect" });

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      error: {
        code: "INVALID_CREDENTIALS",
        message: "Invalid credentials",
      },
    });
  });

  it("requires a live session and invalidates it on logout", async () => {
    const anonymous = await request(createApp()).get("/api/v1/auth/session");
    expect(anonymous.status).toBe(401);

    const agent = request.agent(createApp());
    const login = await agent
      .post("/api/v1/auth/login")
      .send({ password: process.env.QLEAVES_ADMIN_SEED_PASSWORD });
    expect(login.status).toBe(200);

    const authenticated = await agent.get("/api/v1/auth/session");
    expect(authenticated.status).toBe(200);
    expect(authenticated.body).toEqual({
      authenticated: true,
      admin: { name: "QLeaves Development Admin" },
    });

    const logout = await agent.post("/api/v1/auth/logout");
    expect(logout.status).toBe(204);
    expect(logout.headers["set-cookie"]?.[0]).toContain(
      "qleaves_admin=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0",
    );

    const expired = await agent.get("/api/v1/auth/session");
    expect(expired.status).toBe(401);
  });

  it("rejects malformed encoded session cookies without a server error", async () => {
    const app = createApp();
    const malformed = "qleaves_admin=%E0%A4%A";
    const response = await request(app).get("/api/v1/auth/session").set("Cookie", malformed);
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("AUTHENTICATION_REQUIRED");
    await request(app).post("/api/v1/auth/logout").set("Cookie", malformed).expect(204);
  });

  it("throttles repeated incorrect password attempts", async () => {
    const app = createApp();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await request(app).post("/api/v1/auth/login").send({ password: "incorrect" })).status).toBe(401);
    }
    const throttled = await request(app).post("/api/v1/auth/login").send({ password: "incorrect" });
    expect(throttled.status).toBe(429);
    expect(throttled.body.error.code).toBe("TOO_MANY_LOGIN_ATTEMPTS");
  });
});
