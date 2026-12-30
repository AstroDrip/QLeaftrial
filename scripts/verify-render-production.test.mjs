import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyRenderProduction } from "./verify-render-production.mjs";

const base = { NODE_ENV: "production", PUBLIC_SITE_URL: "https://qleaves.qa", ALLOWED_ORIGINS: "https://qleaves.qa", QLEAVES_DATABASE_PROVIDER: "postgresql" };

test("production API requires live service configuration while keeping secrets server-only", () => {
  const api = { ...base, QLEAVES_WEB_DIST: "apps/web/dist", SUPABASE_URL: "https://project.supabase.co", SUPABASE_SECRET_KEY: "secret", SUPABASE_PRODUCT_IMAGE_BUCKET: "products", SUPABASE_BLOG_IMAGE_BUCKET: "blog", DATABASE_URL: "postgres://user:secret@db.project.supabase.co", DIRECT_URL: "postgres://user:secret@db.project.supabase.co", QLEAVES_DATABASE_CA: "ca", RATE_LIMIT_SALT: "0123456789abcdef0123456789abcdef" };
  assert.equal(verifyRenderProduction(api, "api"), true);
  assert.throws(() => verifyRenderProduction({ ...api, QLEAVES_STAGING: "1" }, "api"), /must not enable/);
  assert.throws(() => verifyRenderProduction({ ...api, VITE_SUPABASE_SECRET_KEY: "secret" }, "api"), /must not use VITE_/);
});

test("static build requires production origin and database values but rejects API secrets", () => {
  const site = { ...base, SUPABASE_URL: "https://project.supabase.co", DATABASE_URL: "postgres://readonly:secret@db.project.supabase.co", DIRECT_URL: "postgres://readonly:secret@db.project.supabase.co" };
  assert.equal(verifyRenderProduction(site, "static"), true);
  assert.throws(() => verifyRenderProduction({ ...site, SUPABASE_SECRET_KEY: "secret" }, "static"), /API-only secrets/);
  assert.throws(() => verifyRenderProduction({ ...site, PUBLIC_SITE_URL: "https://preview.onrender.com" }, "static"), /qleaves.qa/);
});
