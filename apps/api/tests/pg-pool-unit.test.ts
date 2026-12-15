import { afterEach, describe, expect, it, vi } from "vitest";
import { getPool, closePool, runtimePoolOptions } from "../src/lib/pg-pool.js";

describe("PostgreSQL pool lifecycle", () => {
  afterEach(async () => { await closePool(); vi.unstubAllEnvs(); });

  it("reuses one bounded pool and closes it explicitly", async () => {
    vi.stubEnv("QLEAVES_DATABASE_PROVIDER", "postgresql");
    vi.stubEnv("DATABASE_URL", "postgresql://test:test@127.0.0.1:5432/disposable");
    vi.stubEnv("DB_POOL_MAX", "99");
    const pool = getPool();
    expect(getPool()).toBe(pool);
    expect(pool.options.max).toBe(5);
    await closePool();
    expect(pool.ending).toBe(true);
    expect(getPool()).not.toBe(pool);
  });

  it("rejects a non-PostgreSQL provider", () => {
    vi.stubEnv("QLEAVES_DATABASE_PROVIDER", "sqlite");
    expect(() => getPool()).toThrow("PostgreSQL is required");
  });

  it("maps legacy URL options while retaining supported application name", () => {
    vi.stubEnv("QLEAVES_DATABASE_PROVIDER", "postgresql");
    vi.stubEnv("DATABASE_URL", "postgresql://test:test@127.0.0.1:5432/disposable?pgbouncer=true&connection_limit=1&pool_timeout=8&connect_timeout=4&schema=public&application_name=qleaves");
    const parsed = new URL(getPool().options.connectionString!);
    expect(parsed.searchParams.has("connection_limit")).toBe(false);
    expect(parsed.searchParams.has("pgbouncer")).toBe(false);
    expect(parsed.searchParams.has("schema")).toBe(false);
    expect(parsed.searchParams.get("application_name")).toBe("qleaves");
    expect(getPool().options.max).toBe(1);
    expect(getPool().options.connectionTimeoutMillis).toBe(4000);
  });

  it("rejects an unsupported schema", () => {
    vi.stubEnv("QLEAVES_DATABASE_PROVIDER", "postgresql");
    vi.stubEnv("DATABASE_URL", "postgresql://test:test@127.0.0.1:5432/disposable?schema=private");
    expect(() => getPool()).toThrow(/schema/i);
  });
  it("rejects active pool target changes", async () => {
    vi.stubEnv("QLEAVES_DATABASE_PROVIDER", "postgresql");
    vi.stubEnv("DATABASE_URL", "postgresql://test:test@127.0.0.1:5432/disposable");
    getPool();
    vi.stubEnv("DATABASE_URL", "postgresql://test:test@127.0.0.1:5433/other");
    expect(() => getPool()).toThrow(/configuration changed/);
    await closePool();
  });
  it("enforces TLS and validates URL parameters without opening a connection", () => {
    const env = { QLEAVES_DATABASE_PROVIDER: "postgresql", NODE_ENV: "production", DATABASE_URL: "postgresql://postgres.test:fake@region.pooler.supabase.com:6543/postgres?sslmode=require&pgbouncer=true" };
    expect(runtimePoolOptions(env).ssl).toMatchObject({ rejectUnauthorized: true });
    for (const option of ["sslmode=disable", "host=other", "pool_timeout=0", "schema=private", "connection_limit=0", "sslmode=require&sslmode=disable"]) {
      expect(() => runtimePoolOptions({ ...env, DATABASE_URL: env.DATABASE_URL.split("?")[0] + "?" + option })).toThrow();
    }
    expect(() => runtimePoolOptions({ ...env, NODE_ENV: "test" })).toThrow(/loopback/);
  });
});
