import { rows, first } from "../../src/lib/db-query.js";
import type { AdminUserRow, ProductRow, AdminAuditLogRow } from "../../src/lib/db-rows.js";
import { requireRow, fixtureCount } from "../sql-fixtures.js";
import { closePool } from "../../src/lib/pg-pool.js";
import argon2 from "argon2";
import pg from "pg";
import request from "supertest";
import { afterAll, describe, expect, it, vi } from "vitest";
import { authenticatePassword } from "../../src/modules/auth/auth.service";
import { createApp } from "../../src/app";
import { rotateAdmin, rotationTarget } from "../../scripts/rotate-admin-password";
import { loggedInAgent, resetDatabase, seededProduct } from "../helpers";
import { PG_TEST_URL } from "./global-setup";

describe("guarded existing-admin rotation", () => {
  afterAll(() => closePool());
  it("rejects a different project or transaction pooler", () => {
    const ref = "abcdefghijklmnopqrst";
    const url = `postgresql://postgres.${ref}:fake@aws-0-ap-south-1.pooler.supabase.com:5432/postgres`;
    expect(rotationTarget(url, ref)).toBe(url);
    expect(() => rotationTarget(url, "zyxwvutsrqponmlkjihg")).toThrow();
    expect(() => rotationTarget(url.replace(":5432", ":6543"), ref)).toThrow();
  });
  it("rotates only the existing account, invalidates sessions, and keeps catalogue fields", async () => {
    await resetDatabase();
    const product = await seededProduct("house-plant");
    const old = await loggedInAgent();
    const before = await rows<AdminUserRow>("SELECT * FROM public.\"AdminUser\"",[]);
    expect(before).toHaveLength(1);
    const db = new pg.Client({ connectionString: PG_TEST_URL });
    await db.connect();
    const password = "test-only-rotated-password-123";
    try {
      const hash = await argon2.hash(password);
      await expect(rotateAdmin(db, hash, "absent@example.invalid")).rejects.toThrow();
      expect(await rows<AdminUserRow>("SELECT * FROM public.\"AdminUser\"",[])).toEqual(before);
      expect(await rotateAdmin(db, hash)).toBeGreaterThan(0);
      const account = await requireRow<AdminUserRow>("SELECT * FROM public.\"AdminUser\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[before[0].id]);
      expect(account.email).toBe(before[0].email);
      expect(await argon2.verify(account.passwordHash, password)).toBe(true);
      expect(await first<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[product.id])).toEqual(product);
      expect(await fixtureCount("SELECT count(*) FROM public.\"Session\"",[])).toBe(0);
      expect((await old.get("/api/v1/auth/session")).status).toBe(401);
      expect((await request(createApp()).post("/api/v1/auth/login").send({ password: process.env.QLEAVES_ADMIN_SEED_PASSWORD })).status).toBe(401);
      expect((await request(createApp()).post("/api/v1/auth/login").send({ password })).status).toBe(200);
      const audit = await first<AdminAuditLogRow>("SELECT * FROM public.\"AdminAuditLog\" WHERE \"action\" IS NOT DISTINCT FROM $1 LIMIT 1",["admin.password.rotate"]);
      expect(audit?.detail).not.toContain(password);
    } finally { await db.end(); }
  });
  it("does not issue a late session for a hash verified before rotation", async () => {
    await resetDatabase();
    await seededProduct("house-plant");
    const db = new pg.Client({ connectionString: PG_TEST_URL });
    await db.connect();
    let reached!: () => void;
    let resume!: () => void;
    const verifying = new Promise<void>(resolve => { reached = resolve; });
    const release = new Promise<void>(resolve => { resume = resolve; });
    const originalVerify = argon2.verify.bind(argon2);
    const spy = vi.spyOn(argon2, "verify").mockImplementationOnce(async (hash, password, options) => {
      const matched = await originalVerify(hash, password, options);
      reached();
      await release;
      return matched;
    });
    const login = authenticatePassword(process.env.QLEAVES_ADMIN_SEED_PASSWORD!);
    try {
      await verifying;
      await rotateAdmin(db, await argon2.hash("test-only-second-rotation-123"));
      resume();
      expect(await login).toBeNull();
      expect(await fixtureCount("SELECT count(*) FROM public.\"Session\"",[])).toBe(0);
    } finally { resume(); await login.catch(() => undefined); spy.mockRestore(); await db.end(); }
  });
});
