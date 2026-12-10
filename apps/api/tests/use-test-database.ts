import { TEST_DATABASE_URL } from "./test-database-path";

process.env.QLEAVES_DATABASE_PROVIDER = "sqlite";
process.env.QLEAVES_SQLITE_URL = TEST_DATABASE_URL;
// Never inherit production PostgreSQL URLs in the SQLite suite, even if a test
// temporarily simulates the PostgreSQL provider to exercise storage behaviour.
// Explicit empty values also prevent Prisma from filling these from an ignored .env.
process.env.DATABASE_URL = "";
process.env.DIRECT_URL = "";

// Prisma may load apps/api/.env. Keep integration credentials out of tests unless a test sets a fixture value.
for (const name of [
  "EMAIL_PROVIDER_API_KEY", "ORDER_NOTIFICATION_EMAIL", "EMAIL_FROM", "CRON_SECRET", "PUBLIC_SITE_URL",
  "GOOGLE_SHEETS_ID", "GOOGLE_SERVICE_ACCOUNT_EMAIL", "GOOGLE_PRIVATE_KEY",
  "SUPABASE_URL", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_PRODUCT_IMAGE_BUCKET",
  "FAWRAN_RECIPIENT_NAME", "FAWRAN_RECIPIENT_IDENTIFIER",
]) process.env[name] = "";
