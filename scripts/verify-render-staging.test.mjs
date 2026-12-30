import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyStaging } from './verify-render-staging.mjs';

const stage = 'a'.repeat(20);
const live = 'b'.repeat(20);
const siteOrigin = 'https://qleaves-staging-web.onrender.com';
const apiOrigin = 'https://qleaves-staging-api.onrender.com';
const env = {
  QLEAVES_STAGING: '1',
  QLEAVES_STAGING_ORIGIN: siteOrigin,
  QLEAVES_STAGING_API_ORIGIN: apiOrigin,
  QLEAVES_STAGING_PROJECT_REF: stage,
  QLEAVES_LIVE_PROJECT_REF: live,
  DATABASE_URL: `postgresql://postgres.${stage}:test@aws-0-region.pooler.supabase.com:6543/postgres`,
  DIRECT_URL: `postgresql://postgres.${stage}:test@aws-0-region.pooler.supabase.com:5432/postgres`,
  SUPABASE_URL: `https://${stage}.supabase.co`,
  PUBLIC_SITE_URL: siteOrigin,
  ALLOWED_ORIGINS: siteOrigin,
  QLEAVES_WEB_DIST: 'apps/web/dist',
};

test('static-site target accepts the two distinct staging origins and staging-only data services', () => {
  assert.equal(verifyStaging(env, 'static'), true);
});

test('API target requires the built SEO shell location', () => {
  assert.equal(verifyStaging(env, 'api'), true);
  const { QLEAVES_WEB_DIST: _ignored, ...withoutShell } = env;
  assert.throws(() => verifyStaging(withoutShell, 'api'));
});

test('staging refuses the live database, storage, site origin, API origin and live Sheet', () => {
  const wrongValues = [
    { QLEAVES_STAGING_PROJECT_REF: live },
    { DATABASE_URL: env.DATABASE_URL.replace(stage, live) },
    { DIRECT_URL: env.DIRECT_URL.replace(stage, live) },
    { SUPABASE_URL: `https://${live}.supabase.co` },
    { PUBLIC_SITE_URL: 'https://qleaves.qa' },
    { ALLOWED_ORIGINS: `${siteOrigin},https://qleaves.qa` },
    { QLEAVES_STAGING_API_ORIGIN: siteOrigin },
    { GOOGLE_SHEETS_ID: 'live', QLEAVES_STAGING_SHEET_ID: 'live', QLEAVES_LIVE_SHEET_ID: 'live' },
  ];
  for (const wrong of wrongValues) assert.throws(() => verifyStaging({ ...env, ...wrong }, 'api'));
});

test('staging cron is pinned to the API host and requires its shared secret', () => {
  assert.equal(verifyStaging({
    QLEAVES_STAGING: '1',
    QLEAVES_STAGING_ORIGIN: siteOrigin,
    QLEAVES_STAGING_API_ORIGIN: apiOrigin,
    QLEAVES_WORKER_URL: apiOrigin,
    CRON_SECRET: 'staging-only-cron-secret-0123456789',
  }, 'worker'), true);
  assert.throws(() => verifyStaging({
    QLEAVES_STAGING: '1',
    QLEAVES_STAGING_ORIGIN: siteOrigin,
    QLEAVES_STAGING_API_ORIGIN: apiOrigin,
    QLEAVES_WORKER_URL: 'https://qleaves.qa',
    CRON_SECRET: 'staging-only-cron-secret-0123456789',
  }, 'worker'));
  assert.throws(() => verifyStaging({
    QLEAVES_STAGING: '1',
    QLEAVES_STAGING_ORIGIN: siteOrigin,
    QLEAVES_STAGING_API_ORIGIN: apiOrigin,
    QLEAVES_WORKER_URL: apiOrigin,
    CRON_SECRET: 'short',
  }, 'worker'));
});

test('the legacy boolean worker selector remains compatible', () => {
  assert.equal(verifyStaging({
    QLEAVES_STAGING: '1',
    QLEAVES_STAGING_ORIGIN: siteOrigin,
    QLEAVES_STAGING_API_ORIGIN: apiOrigin,
    QLEAVES_WORKER_URL: apiOrigin,
    CRON_SECRET: 'staging-only-cron-secret-0123456789',
  }, true), true);
});
