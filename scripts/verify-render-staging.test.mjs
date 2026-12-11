import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyStaging } from './verify-render-staging.mjs';
const stage = 'a'.repeat(20), live = 'b'.repeat(20), origin = 'https://qleaves-staging.onrender.com';
const env = { QLEAVES_STAGING: '1', QLEAVES_STAGING_ORIGIN: origin, QLEAVES_STAGING_PROJECT_REF: stage, QLEAVES_LIVE_PROJECT_REF: live,
 DATABASE_URL: `postgresql://postgres.${stage}:test@aws-0-region.pooler.supabase.com:6543/postgres`, DIRECT_URL: `postgresql://postgres.${stage}:test@aws-0-region.pooler.supabase.com:5432/postgres`, SUPABASE_URL: `https://${stage}.supabase.co`, PUBLIC_SITE_URL: origin, ALLOWED_ORIGINS: origin };
test('staging refuses live database, mismatched storage, live origin and live Sheet', () => {
 assert.doesNotThrow(() => verifyStaging(env));
 for (const wrong of [{ QLEAVES_STAGING_PROJECT_REF: live }, { DATABASE_URL: env.DATABASE_URL.replace(stage, live) }, { DIRECT_URL: env.DIRECT_URL.replace(stage, live) }, { SUPABASE_URL: `https://${live}.supabase.co` }, { PUBLIC_SITE_URL: 'https://qleaves.qa' }, { ALLOWED_ORIGINS: `${origin},https://qleaves.qa` }, { GOOGLE_SHEETS_ID: 'live', QLEAVES_STAGING_SHEET_ID: 'live', QLEAVES_LIVE_SHEET_ID: 'live' }]) assert.throws(() => verifyStaging({...env,...wrong}));
});
test('staging cron is pinned to the configured staging host', () => {
 assert.doesNotThrow(() => verifyStaging({...env,QLEAVES_WORKER_URL:origin},true));
 assert.throws(() => verifyStaging({...env,QLEAVES_WORKER_URL:'https://qleaves.qa'},true));
});
