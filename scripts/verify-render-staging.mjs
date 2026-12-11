import { pathToFileURL } from 'node:url';

function databaseRef(raw) {
  const url = new URL(raw);
  if (/^db\.[a-z0-9]+\.supabase\.co$/.test(url.hostname)) return url.hostname.split('.')[1];
  if (url.hostname.endsWith('.pooler.supabase.com')) return decodeURIComponent(url.username).split('.').slice(1).join('.');
  return null;
}
function stagingOrigin(raw) {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password || url.origin !== raw || !url.hostname.endsWith('.onrender.com')) throw new Error('Use the exact staging onrender.com HTTPS origin');
  return url.origin;
}
export function verifyStaging(env, worker = false) {
  if (env.QLEAVES_STAGING !== '1') throw new Error('QLEAVES_STAGING must be 1');
  const origin = stagingOrigin(env.QLEAVES_STAGING_ORIGIN);
  if (worker) {
    if (stagingOrigin(env.QLEAVES_WORKER_URL) !== origin) throw new Error('Worker must target the configured staging origin');
    return;
  }
  const stage = env.QLEAVES_STAGING_PROJECT_REF, live = env.QLEAVES_LIVE_PROJECT_REF;
  if (!/^[a-z0-9]{20}$/.test(stage ?? '') || !/^[a-z0-9]{20}$/.test(live ?? '') || stage === live) throw new Error('Set distinct real staging and live Supabase project references');
  if (databaseRef(env.DATABASE_URL) !== stage || databaseRef(env.DIRECT_URL) !== stage || new URL(env.SUPABASE_URL).origin !== `https://${stage}.supabase.co`) throw new Error('Database and Storage must all belong to the staging project');
  if (stagingOrigin(env.PUBLIC_SITE_URL) !== origin || env.ALLOWED_ORIGINS !== origin) throw new Error('Public URL and allowed origin must match the configured staging origin');
  // Do not accept the live provider configuration by accident. Dedicated integration credentials are configured separately.
  if (env.GOOGLE_SHEETS_ID && (!env.QLEAVES_STAGING_SHEET_ID || env.GOOGLE_SHEETS_ID !== env.QLEAVES_STAGING_SHEET_ID || !env.QLEAVES_LIVE_SHEET_ID || env.GOOGLE_SHEETS_ID === env.QLEAVES_LIVE_SHEET_ID)) throw new Error('Use a separately verified staging Sheet');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { verifyStaging(process.env, process.argv.includes('--worker')); console.log('Render staging isolation check passed'); }
  catch { console.error('Render staging isolation check failed. Review the staging-only project, origin and integration settings in docs/deployment/RENDER_DEPLOYMENT.md.'); process.exitCode = 1; }
}
