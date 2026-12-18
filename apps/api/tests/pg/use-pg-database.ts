process.env.QLEAVES_STORAGE_MODE = "local";
import { randomUUID } from "node:crypto";
import { inject, beforeAll, afterAll, afterEach } from "vitest";
const PG_TEST_URL=inject("pgTestUrl");
process.env.QLEAVES_DISPOSABLE_DATA_DIR=inject("pgTestDataDir");
process.env.QLEAVES_DATABASE_CA="";
process.env.VERCEL="";

// Every module in this run talks to the throwaway PostgreSQL started by global-setup.ts, with a pool large enough for
// orders to really run at the same time. Email and other outside services are switched off.
process.env.NODE_ENV = "test";
process.env.ALLOW_PRODUCTION_SEED = "false";
process.env.QLEAVES_DATABASE_PROVIDER = "postgresql";
process.env.DATABASE_URL = PG_TEST_URL;
process.env.DIRECT_URL = PG_TEST_URL;
process.env.DB_POOL_MAX = "5";
// The seed requires its own admin password for PostgreSQL (never the development one). This throwaway database gets a
// random one for the run, and the test helpers log in with it.
process.env.QLEAVES_ADMIN_SEED_PASSWORD = `pg-test-${randomUUID()}`;
// Explicit empty values prevent ignored .env files or inherited production credentials from enabling integrations.
for (const name of [
  "EMAIL_PROVIDER_API_KEY", "ORDER_NOTIFICATION_EMAIL", "EMAIL_FROM", "CRON_SECRET", "PUBLIC_SITE_URL",
  "GOOGLE_SHEETS_ID", "GOOGLE_SERVICE_ACCOUNT_EMAIL", "GOOGLE_PRIVATE_KEY",
  "SUPABASE_URL", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_PRODUCT_IMAGE_BUCKET", "SUPABASE_BLOG_IMAGE_BUCKET",
  "FAWRAN_RECIPIENT_NAME", "FAWRAN_RECIPIENT_IDENTIFIER", "RATE_LIMIT_SALT", "ALLOWED_ORIGINS",
]) process.env[name] = "";

// Reset once per test file, in addition to the test's own hooks. Never reset an unverified cluster.
beforeAll(async()=>{
 const {fixtureWrite}=await import('../sql-fixtures.js');
 await fixtureWrite('TRUNCATE public."AdminUser",public."StoreSettings",public."Session",public."Product",public."Category",public."ProductCategory",public."BlogArticle",public."BlogImage",public."ProductMedia",public."Order",public."AdminAuditLog",public."NotificationOutbox",public."OrderDeliveryLocation",public."OrderItem",public."Review",public."ReviewInvitation",public."RateLimitBucket" CASCADE');
 const {closePool}=await import('../../src/lib/pg-pool.js');await closePool();
});
afterEach(async()=>{const {restoreSqlFaults}=await import('../sql-faults.js');restoreSqlFaults();});
afterAll(async()=>{const {settleBackgroundWork}=await import('../../src/lib/after-response.js');await settleBackgroundWork();const {closePool}=await import('../../src/lib/pg-pool.js');await closePool();});
