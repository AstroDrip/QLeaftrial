export const PREVIEW_PORT = 54350;
export const PREVIEW_ORIGIN = `http://127.0.0.1:${PREVIEW_PORT}`;

export function localPreviewEnvironment(url: string, salt: string): Record<string, string> {
  const target = new URL(url);
  if (target.protocol !== "postgresql:" || target.hostname !== "127.0.0.1" || target.port !== "54349" || target.pathname !== "/qleaves_restore" || target.username !== "postgres" || !/^[a-f0-9]{48}$/.test(target.password) || target.search || target.hash) {
    throw new Error("Verified local-copy database URL required");
  }
  // Empty strings are intentional: Prisma must not fill these keys from a local .env.
  return {
    NODE_ENV: "development", QLEAVES_DATABASE_PROVIDER: "postgresql",
    DATABASE_URL: url, DIRECT_URL: url, QLEAVES_SQLITE_URL: "", DB_POOL_MAX: "2",
    PORT: String(PREVIEW_PORT), QLEAVES_STAGING: "1", PUBLIC_SITE_URL: PREVIEW_ORIGIN,
    ALLOWED_ORIGINS: PREVIEW_ORIGIN, RATE_LIMIT_SALT: salt,
    SUPABASE_URL: "", SUPABASE_SECRET_KEY: "", SUPABASE_SERVICE_ROLE_KEY: "",
    SUPABASE_PRODUCT_IMAGE_BUCKET: "", SUPABASE_BLOG_IMAGE_BUCKET: "",
    EMAIL_PROVIDER_API_KEY: "", ORDER_NOTIFICATION_EMAIL: "", EMAIL_FROM: "",
    GOOGLE_SHEETS_ID: "", GOOGLE_SERVICE_ACCOUNT_EMAIL: "", GOOGLE_PRIVATE_KEY: "", GOOGLE_SHEETS_TAB: "",
    CRON_SECRET: "", FAWRAN_RECIPIENT_NAME: "", FAWRAN_RECIPIENT_IDENTIFIER: "",
  };
}

export function acceptsLocalPreviewRequest(host: string | undefined, origin: string | undefined): boolean {
  return host === `127.0.0.1:${PREVIEW_PORT}` && (!origin || origin === PREVIEW_ORIGIN);
}
