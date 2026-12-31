import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyRenderStaging } from "./verify-render-staging.mjs";

const base = { NODE_ENV: "production", QLEAVES_STAGING: "1", QLEAVES_DATABASE_PROVIDER: "postgresql", QLEAVES_STAGING_ORIGIN: "https://qleaves-staging-web.onrender.com", QLEAVES_STAGING_API_ORIGIN: "https://qleaves-staging-api.onrender.com", PUBLIC_SITE_URL: "https://qleaves-staging-web.onrender.com", ALLOWED_ORIGINS: "https://qleaves-staging-web.onrender.com", QLEAVES_STAGING_PROJECT_REF: "aaaaaaaaaaaaaaaaaaaa", QLEAVES_LIVE_PROJECT_REF: "bbbbbbbbbbbbbbbbbbbb" };
test("accepts separately provisioned staging static configuration", () => assert.equal(verifyRenderStaging({ ...base, SUPABASE_URL: "https://aaaaaaaaaaaaaaaaaaaa.supabase.co", DATABASE_URL: "postgres://u:p@db.aaaaaaaaaaaaaaaaaaaa.supabase.co/db", DIRECT_URL: "postgres://u:p@db.aaaaaaaaaaaaaaaaaaaa.supabase.co/db" }, "static"), true));
test("accepts staging API settings without Vite secrets", () => assert.equal(verifyRenderStaging({ ...base, QLEAVES_WEB_DIST: "apps/web/dist", SUPABASE_URL: "https://aaaaaaaaaaaaaaaaaaaa.supabase.co", SUPABASE_SECRET_KEY: "staging-only", DATABASE_URL: "postgres://u:p@db.aaaaaaaaaaaaaaaaaaaa.supabase.co/db", DIRECT_URL: "postgres://u:p@db.aaaaaaaaaaaaaaaaaaaa.supabase.co/db", RATE_LIMIT_SALT: "0123456789abcdef0123456789abcdef" }, "api"), true));
test("rejects live project reuse, production origins and client secrets", () => {
  assert.throws(() => verifyRenderStaging({ ...base, QLEAVES_LIVE_PROJECT_REF: base.QLEAVES_STAGING_PROJECT_REF }, "static"), /must differ/);
  assert.throws(() => verifyRenderStaging({ ...base, PUBLIC_SITE_URL: "https://qleaves.qa" }, "static"), /staging web origin/);
  assert.throws(() => verifyRenderStaging({ ...base, ALLOWED_ORIGINS: `${base.ALLOWED_ORIGINS},https://qleaves.qa` }, "static"), /production domain/);
  assert.throws(() => verifyRenderStaging({ ...base, VITE_DATABASE_URL: "secret" }, "static"), /VITE_/);
  assert.throws(() => verifyRenderStaging({ ...base, SUPABASE_URL: "https://aaaaaaaaaaaaaaaaaaaa.supabase.co", DATABASE_URL: "postgres://u:p@db.bbbbbbbbbbbbbbbbbbbb.supabase.co/db", DIRECT_URL: "postgres://u:p@db.aaaaaaaaaaaaaaaaaaaa.supabase.co/db" }, "static"), /DATABASE_URL must belong/);
});
