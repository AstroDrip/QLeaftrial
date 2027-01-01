import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyRenderStaging } from "./verify-render-staging.mjs";

const base = {
  NODE_ENV: "production",
  QLEAVES_STAGING: "1",
  QLEAVES_DATABASE_PROVIDER: "postgresql",
  QLEAVES_STAGING_ORIGIN: "https://qleaves-staging-web.onrender.com",
  QLEAVES_STAGING_API_ORIGIN: "https://qleaves-staging-api.onrender.com",
  PUBLIC_SITE_URL: "https://qleaves-staging-web.onrender.com",
  ALLOWED_ORIGINS: "https://qleaves-staging-web.onrender.com"
};

const staticDatabase = {
  SUPABASE_URL: "https://aaaaaaaaaaaaaaaaaaaa.supabase.co",
  DATABASE_URL: "postgres://u:p@db.aaaaaaaaaaaaaaaaaaaa.supabase.co/db",
  DIRECT_URL: "postgres://u:p@db.aaaaaaaaaaaaaaaaaaaa.supabase.co/db"
};

test("accepts static configuration using the owner-selected Supabase project", () => {
  assert.equal(
    verifyRenderStaging({ ...base, ...staticDatabase }, "static"),
    true
  );
});

test("accepts API configuration using the owner-selected Supabase project", () => {
  assert.equal(
    verifyRenderStaging({
      ...base,
      ...staticDatabase,
      QLEAVES_WEB_DIST: "apps/web/dist",
      SUPABASE_SECRET_KEY: "server-only-test-key",
      RATE_LIMIT_SALT: "0123456789abcdef0123456789abcdef"
    }, "api"),
    true
  );
});

test("rejects production origins and client-side secrets", () => {
  assert.throws(
    () => verifyRenderStaging({
      ...base,
      ...staticDatabase,
      PUBLIC_SITE_URL: "https://qleaves.qa"
    }, "static"),
    /staging web origin/
  );

  assert.throws(
    () => verifyRenderStaging({
      ...base,
      ...staticDatabase,
      ALLOWED_ORIGINS: `${base.ALLOWED_ORIGINS},https://qleaves.qa`
    }, "static"),
    /production domain/
  );

  assert.throws(
    () => verifyRenderStaging({
      ...base,
      ...staticDatabase,
      VITE_DATABASE_URL: "secret"
    }, "static"),
    /VITE_/
  );
});

test("rejects database URLs belonging to a different Supabase project", () => {
  assert.throws(
    () => verifyRenderStaging({
      ...base,
      ...staticDatabase,
      DATABASE_URL: "postgres://u:p@db.bbbbbbbbbbbbbbbbbbbb.supabase.co/db"
    }, "static"),
    /same Supabase project/
  );
});
