import { pathToFileURL } from "node:url";

const SECRET_NAMES = ["DATABASE_URL", "DIRECT_URL", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "GOOGLE_PRIVATE_KEY", "EMAIL_PROVIDER_API_KEY", "RATE_LIMIT_SALT", "CRON_SECRET", "QLEAVES_DATABASE_CA"];
function fail(message) { throw new Error(message); }
function origin(value, name) {
  let parsed;
  try { parsed = new URL(value); } catch { fail(`${name} must be a valid HTTPS origin`); }
  if (parsed.protocol !== "https:" || parsed.origin !== value || parsed.pathname !== "/" || parsed.search || parsed.hash) fail(`${name} must be an exact HTTPS origin`);
  return parsed;
}
function projectRef(value) {
  try { return new URL(value).hostname.match(/^([a-z0-9]+)\.supabase\.co$/)?.[1] ?? null; } catch { return null; }
}
function databaseRef(value) {
  try {
    const url = new URL(value);
    const direct = url.hostname.match(/^db\.([a-z0-9]+)\.supabase\.co$/)?.[1];
    if (direct) return direct;
    if (url.hostname.endsWith(".pooler.supabase.com")) {
      const parts = decodeURIComponent(url.username).split(".");
      return parts.length > 1 ? parts.slice(1).join(".") : null;
    }
  } catch { return null; }
  return null;
}
export function verifyRenderStaging(env, target) {
  if (!["static", "api"].includes(target)) fail("Target must be static or api");
  if (env.NODE_ENV !== "production" || env.QLEAVES_STAGING !== "1") fail("Render must run in explicit production-runtime staging mode");
  if (env.QLEAVES_DATABASE_PROVIDER !== "postgresql") fail("QLEAVES_DATABASE_PROVIDER must be postgresql");
  const web = origin(env.QLEAVES_STAGING_ORIGIN, "QLEAVES_STAGING_ORIGIN");
  const api = origin(env.QLEAVES_STAGING_API_ORIGIN, "QLEAVES_STAGING_API_ORIGIN");
  if (web.origin === api.origin || ["https://qleaves.qa", "https://www.qleaves.qa"].includes(web.origin) || ["https://qleaves.qa", "https://www.qleaves.qa"].includes(api.origin)) fail("Staging origins must be separate from each other and the production domains");
  if (env.PUBLIC_SITE_URL !== web.origin) fail("PUBLIC_SITE_URL must match the staging web origin");
  if (!(env.ALLOWED_ORIGINS ?? "").split(",").map(v => v.trim()).includes(web.origin)) fail("ALLOWED_ORIGINS must include the staging web origin");
  if ((env.ALLOWED_ORIGINS ?? "").split(",").map(v => v.trim()).some(v => ["https://qleaves.qa", "https://www.qleaves.qa"].includes(v))) fail("ALLOWED_ORIGINS must not include a production domain");
  for (const name of SECRET_NAMES) if (typeof env[`VITE_${name}`] === "string" && env[`VITE_${name}`].trim()) fail(`${name} must not be exposed through VITE_`);
  if (!env.QLEAVES_STAGING_PROJECT_REF || !/^[a-z0-9]{20}$/.test(env.QLEAVES_STAGING_PROJECT_REF)) fail("A separately provisioned staging Supabase project reference is required");
  if (!env.QLEAVES_LIVE_PROJECT_REF || !/^[a-z0-9]{20}$/.test(env.QLEAVES_LIVE_PROJECT_REF)) fail("The owner must identify the live project reference for staging isolation checks");
  if (env.QLEAVES_STAGING_PROJECT_REF === env.QLEAVES_LIVE_PROJECT_REF) fail("Staging and live Supabase project references must differ");
  if (env.SUPABASE_URL && projectRef(env.SUPABASE_URL) !== env.QLEAVES_STAGING_PROJECT_REF) fail("SUPABASE_URL must belong to the staging project");
  for (const name of ["DATABASE_URL", "DIRECT_URL"]) if (env[name]) {
    if (databaseRef(env[name]) !== env.QLEAVES_STAGING_PROJECT_REF) fail(`${name} must belong to the staging project`);
  }
  if (target === "static") {
    if (!env.DATABASE_URL?.trim() || !env.DIRECT_URL?.trim() || !env.SUPABASE_URL?.trim()) fail("Static catalogue generation requires owner-provisioned staging database credentials");
    for (const name of ["SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "GOOGLE_PRIVATE_KEY", "EMAIL_PROVIDER_API_KEY", "RATE_LIMIT_SALT", "CRON_SECRET"]) if (env[name]?.trim()) fail(`Static Site must not receive ${name}`);
  } else {
    if (env.QLEAVES_WEB_DIST !== "apps/web/dist") fail("API service must use QLEAVES_WEB_DIST=apps/web/dist");
    for (const name of ["SUPABASE_URL", "SUPABASE_SECRET_KEY", "DATABASE_URL", "DIRECT_URL", "RATE_LIMIT_SALT"]) if (!env[name]?.trim()) fail(`API service requires staging ${name}`);
    if (projectRef(env.SUPABASE_URL) !== env.QLEAVES_STAGING_PROJECT_REF) fail("SUPABASE_URL must belong to the staging project");
  }
  return true;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const flags = ["--static", "--api"].filter(flag => process.argv.includes(flag));
    if (flags.length !== 1) fail("Specify exactly one Render target");
    verifyRenderStaging(process.env, flags[0].slice(2));
    console.log(`Render staging ${flags[0].slice(2)} configuration check passed`);
  } catch (error) { console.error(`Render staging configuration check failed: ${error instanceof Error ? error.message : "invalid configuration"}`); process.exitCode = 1; }
}
