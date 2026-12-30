import { pathToFileURL } from 'node:url';

function databaseRef(raw, label) {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error(`${label} is required`);
  let url;
  try { url = new URL(raw); } catch { throw new Error(`${label} must be a valid PostgreSQL URL`); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error(`${label} must use PostgreSQL`);
  if (/^db\.[a-z0-9]+\.supabase\.co$/.test(url.hostname)) return url.hostname.split('.')[1];
  if (url.hostname.endsWith('.pooler.supabase.com')) {
    const parts = decodeURIComponent(url.username).split('.');
    return parts.length > 1 ? parts.slice(1).join('.') : null;
  }
  return null;
}

function stagingOrigin(raw, label) {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error(`${label} is required`);
  let url;
  try { url = new URL(raw); } catch { throw new Error(`${label} must be a valid HTTPS origin`); }
  if (url.protocol !== 'https:' || url.username || url.password || url.origin !== raw || !url.hostname.endsWith('.onrender.com')) {
    throw new Error(`${label} must be the exact staging onrender.com HTTPS origin`);
  }
  return url.origin;
}

function selectTarget(target) {
  // Keep the historical boolean argument working for any existing script/test callers.
  if (typeof target === "boolean") return target ? "worker" : "api";
  return target ?? "api";
}

const SERVER_ONLY_VARIABLES = [
  "DATABASE_URL", "DIRECT_URL", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_PRODUCT_IMAGE_BUCKET", "SUPABASE_BLOG_IMAGE_BUCKET",
  "GOOGLE_PRIVATE_KEY", "GOOGLE_SERVICE_ACCOUNT_EMAIL", "GOOGLE_SHEETS_ID", "RATE_LIMIT_SALT",
  "QLEAVES_ADMIN_SEED_PASSWORD", "QLEAVES_ROTATION_PASSWORD", "EMAIL_PROVIDER_API_KEY",
  "ORDER_NOTIFICATION_EMAIL", "EMAIL_FROM", "CRON_SECRET", "QLEAVES_DATABASE_CA",
  "FAWRAN_RECIPIENT_NAME", "FAWRAN_RECIPIENT_IDENTIFIER",
];
const STATIC_FORBIDDEN_VARIABLES = [
  "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_PRODUCT_IMAGE_BUCKET", "SUPABASE_BLOG_IMAGE_BUCKET",
  "GOOGLE_PRIVATE_KEY", "GOOGLE_SERVICE_ACCOUNT_EMAIL", "GOOGLE_SHEETS_ID", "RATE_LIMIT_SALT", "CRON_SECRET",
  "QLEAVES_ADMIN_SEED_PASSWORD", "QLEAVES_ROTATION_PASSWORD", "EMAIL_PROVIDER_API_KEY",
  "ORDER_NOTIFICATION_EMAIL", "EMAIL_FROM", "FAWRAN_RECIPIENT_NAME", "FAWRAN_RECIPIENT_IDENTIFIER",
];

function verifyEnvironmentSeparation(env, target) {
  const exposed = SERVER_ONLY_VARIABLES.filter(name => typeof env[`VITE_${name}`] === "string" && env[`VITE_${name}`].trim());
  if (exposed.length) throw new Error(`Server-only variables must not use the VITE_ prefix: ${exposed.map(name => `VITE_${name}`).join(", ")}`);
  if (target === "static") {
    const configured = STATIC_FORBIDDEN_VARIABLES.filter(name => typeof env[name] === "string" && env[name].trim());
    if (configured.length) throw new Error(`Static Site must not receive API-only secrets or integrations: ${configured.join(", ")}`);
  }
  if (target === "api" && (!env.SUPABASE_PRODUCT_IMAGE_BUCKET?.trim() || !env.SUPABASE_BLOG_IMAGE_BUCKET?.trim() || (!env.SUPABASE_SECRET_KEY?.trim() && !env.SUPABASE_SERVICE_ROLE_KEY?.trim()))) {
    throw new Error("The API service requires a Supabase server key plus product-image and private blog-image bucket names");
  }
}

export function verifyStaging(env, requestedTarget = 'api') {
  const target = selectTarget(requestedTarget);
  if (!["static", "api", "worker"].includes(target)) throw new Error("Target must be static, api or worker");
  verifyEnvironmentSeparation(env, target);
  if (env.QLEAVES_STAGING !== "1") throw new Error("QLEAVES_STAGING must be 1");

  const siteOrigin = stagingOrigin(env.QLEAVES_STAGING_ORIGIN, 'QLEAVES_STAGING_ORIGIN');
  const apiOrigin = stagingOrigin(env.QLEAVES_STAGING_API_ORIGIN, 'QLEAVES_STAGING_API_ORIGIN');
  if (siteOrigin === apiOrigin) throw new Error('Static site and API must use separate Render origins');

  if (target === 'worker') {
    if (stagingOrigin(env.QLEAVES_WORKER_URL, 'QLEAVES_WORKER_URL') !== apiOrigin) {
      throw new Error('Worker must target the configured staging API origin');
    }
    if (typeof env.CRON_SECRET !== 'string' || env.CRON_SECRET.trim().length < 16) {
      throw new Error('A staging CRON_SECRET of at least 16 characters is required');
    }
    return true;
  }

  const stage = env.QLEAVES_STAGING_PROJECT_REF;
  const live = env.QLEAVES_LIVE_PROJECT_REF;
  if (!/^[a-z0-9]{20}$/.test(stage ?? '') || !/^[a-z0-9]{20}$/.test(live ?? '') || stage === live) {
    throw new Error('Set distinct real staging and live Supabase project references');
  }

  if (databaseRef(env.DATABASE_URL, 'DATABASE_URL') !== stage || databaseRef(env.DIRECT_URL, 'DIRECT_URL') !== stage) {
    throw new Error('Both PostgreSQL URLs must belong to the staging Supabase project');
  }

  let supabaseUrl;
  try { supabaseUrl = new URL(env.SUPABASE_URL); } catch { throw new Error('SUPABASE_URL is required and must be valid'); }
  if (supabaseUrl.origin !== `https://${stage}.supabase.co` || env.SUPABASE_URL !== supabaseUrl.origin) {
    throw new Error('Storage must belong to the staging Supabase project');
  }

  if (stagingOrigin(env.PUBLIC_SITE_URL, 'PUBLIC_SITE_URL') !== siteOrigin || env.ALLOWED_ORIGINS !== siteOrigin) {
    throw new Error('PUBLIC_SITE_URL and ALLOWED_ORIGINS must exactly match the static site origin');
  }

  if (target === 'api' && (typeof env.QLEAVES_WEB_DIST !== 'string' || !env.QLEAVES_WEB_DIST.trim())) {
    throw new Error('The API service must build and provide QLEAVES_WEB_DIST for server-rendered SEO metadata');
  }

  // Do not accept the live provider configuration by accident. Dedicated integration credentials are configured separately.
  if (env.GOOGLE_SHEETS_ID && (
    !env.QLEAVES_STAGING_SHEET_ID || env.GOOGLE_SHEETS_ID !== env.QLEAVES_STAGING_SHEET_ID ||
    !env.QLEAVES_LIVE_SHEET_ID || env.GOOGLE_SHEETS_ID === env.QLEAVES_LIVE_SHEET_ID
  )) {
    throw new Error('Use a separately verified staging Sheet');
  }

  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const flags = ['--static', '--api', '--worker'].filter(flag => process.argv.includes(flag));
  try {
    if (flags.length > 1) throw new Error('Specify only one Render staging target');
    const target = flags[0]?.slice(2) ?? 'api';
    verifyStaging(process.env, target);
    console.log(`Render staging ${target} isolation check passed`);
  } catch {
    console.error('Render staging isolation check failed. Review the staging-only project, static-site origin, API origin and integration settings in docs/deployment/RENDER_DEPLOYMENT.md.');
    process.exitCode = 1;
  }
}
