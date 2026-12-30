import { pathToFileURL } from "node:url";

const PUBLIC_ORIGIN = "https://qleaves.qa";
const SERVER_ONLY = [
  "DATABASE_URL", "DIRECT_URL", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY",
  "GOOGLE_PRIVATE_KEY", "EMAIL_PROVIDER_API_KEY", "RATE_LIMIT_SALT", "CRON_SECRET",
  "QLEAVES_DATABASE_CA", "QLEAVES_ADMIN_SEED_PASSWORD", "QLEAVES_ROTATION_PASSWORD",
];
const STATIC_FORBIDDEN = SERVER_ONLY.filter(name => !["DATABASE_URL", "DIRECT_URL", "QLEAVES_DATABASE_CA"].includes(name));

function databaseProjectRef(raw) {
  try {
    const url = new URL(raw);
    const direct = url.hostname.match(/^db\.([a-z0-9]+)\.supabase\.co$/);
    if (direct) return direct[1];
    if (url.hostname.endsWith(".pooler.supabase.com")) {
      const pieces = decodeURIComponent(url.username).split(".");
      return pieces.length > 1 ? pieces.slice(1).join(".") : null;
    }
  } catch { /* the caller reports a generic invalid production configuration */ }
  return null;
}

function assertProductionDatabase(env) {
  if (env.QLEAVES_DATABASE_PROVIDER !== "postgresql") throw new Error("QLEAVES_DATABASE_PROVIDER must be postgresql");
  if (!env.SUPABASE_URL?.trim()) return;
  let projectRef;
  try {
    const url = new URL(env.SUPABASE_URL);
    if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash) throw new Error();
    projectRef = url.hostname.match(/^([a-z0-9]+)\.supabase\.co$/)?.[1];
  } catch { throw new Error("SUPABASE_URL must identify the existing Supabase project"); }
  if (!projectRef) throw new Error("SUPABASE_URL must identify the existing Supabase project");
  for (const name of ["DATABASE_URL", "DIRECT_URL"]) {
    if (env[name]?.trim() && databaseProjectRef(env[name]) !== projectRef) throw new Error(`${name} must belong to the configured Supabase project`);
  }
}

export function verifyRenderProduction(env, target) {
  if (!["static", "api"].includes(target)) throw new Error("Target must be static or api");
  if (env.NODE_ENV !== "production") throw new Error("Render must run with NODE_ENV=production");
  if (env.QLEAVES_STAGING === "1") throw new Error("Render production must not enable QLEAVES_STAGING");
  assertProductionDatabase(env);
  if (env.PUBLIC_SITE_URL !== PUBLIC_ORIGIN) throw new Error("PUBLIC_SITE_URL must be https://qleaves.qa");
  if (!new Set((env.ALLOWED_ORIGINS ?? "").split(",").map(value => value.trim())).has(PUBLIC_ORIGIN)) {
    throw new Error("ALLOWED_ORIGINS must include https://qleaves.qa");
  }
  const exposed = SERVER_ONLY.filter(name => typeof env[`VITE_${name}`] === "string" && env[`VITE_${name}`].trim());
  if (exposed.length) throw new Error(`Server-only variables must not use VITE_: ${exposed.join(", ")}`);
  if (target === "static") {
    const present = STATIC_FORBIDDEN.filter(name => typeof env[name] === "string" && env[name].trim());
    if (present.length) throw new Error(`Static Site must not receive API-only secrets: ${present.join(", ")}`);
    if (!env.DATABASE_URL?.trim() || !env.DIRECT_URL?.trim()) throw new Error("Static Site build requires its restricted read-only catalogue database credentials");
  } else {
    if (env.QLEAVES_WEB_DIST !== "apps/web/dist") throw new Error("API service must use QLEAVES_WEB_DIST=apps/web/dist");
    for (const name of ["SUPABASE_URL", "SUPABASE_SECRET_KEY", "SUPABASE_PRODUCT_IMAGE_BUCKET", "SUPABASE_BLOG_IMAGE_BUCKET", "DATABASE_URL", "DIRECT_URL", "QLEAVES_DATABASE_CA", "RATE_LIMIT_SALT"]) {
      if (!env[name]?.trim()) throw new Error(`API service requires ${name}`);
    }
    if (env.RATE_LIMIT_SALT.trim().length < 32) throw new Error("RATE_LIMIT_SALT must preserve a production signing key of at least 32 characters");
  }
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const flags = ["--static", "--api"].filter(flag => process.argv.includes(flag));
  try {
    if (flags.length !== 1) throw new Error("Specify exactly one Render target");
    verifyRenderProduction(process.env, flags[0].slice(2));
    console.log(`Render production ${flags[0].slice(2)} configuration check passed`);
  } catch (error) {
    console.error(`Render production configuration check failed: ${error instanceof Error ? error.message : "invalid configuration"}`);
    process.exitCode = 1;
  }
}
