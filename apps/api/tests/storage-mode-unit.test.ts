import { describe, expect, it } from "vitest";
import { storageMode, validateStorageEndpoint } from "../src/lib/storage-mode.js";

describe("independent Storage modes", () => {
  it("local PostgreSQL never implies network Storage", () => {
    const env = { NODE_ENV: "development", QLEAVES_DATABASE_PROVIDER: "postgresql", SUPABASE_URL: "https://real-project.supabase.co" };
    expect(storageMode(env)).toBe("local");
    expect(() => validateStorageEndpoint(env.SUPABASE_URL, env)).toThrow(/disabled/);
  });
  it("fails closed for tests with real project credentials", () => {
    expect(() => storageMode({ NODE_ENV: "test", QLEAVES_STORAGE_MODE: "supabase" })).toThrow(/Tests/);
    expect(() => validateStorageEndpoint("https://real-project.supabase.co", { NODE_ENV: "test", QLEAVES_STORAGE_MODE: "mock" })).toThrow(/fixture/);
    expect(() => validateStorageEndpoint("https://example.supabase.co", { NODE_ENV: "test", QLEAVES_STORAGE_MODE: "mock" })).not.toThrow();
    expect(() => validateStorageEndpoint("http://127.0.0.1:3100", { NODE_ENV: "development", QLEAVES_STORAGE_MODE: "mock" })).not.toThrow();
  });
  it("keeps existing production Storage and prevents an inline fallback", () => {
    expect(storageMode({ NODE_ENV: "production" })).toBe("supabase");
    expect(() => storageMode({ NODE_ENV: "production", QLEAVES_STORAGE_MODE: "local" })).toThrow(/Production/);
    expect(() => validateStorageEndpoint("http://real-project.supabase.co", { NODE_ENV: "production" })).toThrow(/HTTPS/);
  });
});
