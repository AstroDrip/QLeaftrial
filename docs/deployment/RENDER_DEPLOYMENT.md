# Render production deployment

Render is the intended production website host for `https://qleaves.qa`. The Static Site publishes `apps/web/dist`; the Node/Express service handles `/api/*`, `/sitemap.xml`, and server-rendered SEO routes. Both services must deploy the same commit. Keep manual deploys enabled. The existing resource names (`qleaves-staging-web` and `qleaves-staging-api`) are legacy identities; this Blueprint preserves them to avoid creating replacement services or changing their assigned hostnames. Static rewrites continue to target the existing API hostname.

## Source-controlled configuration

The Blueprint keeps the Singapore API region, `0.5c-512mb` plan, `/api/v1/ready` health check, static asset cache rules, route order, legacy image rewrites, and final API catch-all. The Static Site declares `qleaves.qa` and `www.qleaves.qa`; verify in Render that `www` redirects permanently to the apex and that TLS is active. The Static Site no longer emits a global `X-Robots-Tag: noindex, nofollow`. The API runs with `NODE_ENV=production`, `PUBLIC_SITE_URL=https://qleaves.qa`, and `ALLOWED_ORIGINS=https://qleaves.qa`.

Build commands inspect migration state and generate the catalogue, but do not apply migrations or seed data. Catalogue generation uses a PostgreSQL read-only repeatable-read transaction. The build still needs database credentials. Configure the Static Site build with a verified read-only production DB login that cannot write, perform DDL, bypass RLS, or act as a superuser. This repository cannot establish whether such a login exists in the owner-controlled Supabase project. Do not reuse the API runtime credential for the build unless its least-privilege status has been independently verified.

## Environment inventory

Set values in the Render Dashboard from the current production environment. Never copy secret values into Git or logs.

| Variable | Service | Required | Visibility | Purpose / value source |
| --- | --- | --- | --- | --- |
| `NODE_ENV` | API and Static Site build | Yes | Public configuration | `production`, set in Blueprint |
| `NODE_VERSION`, `SKIP_INSTALL_DEPS` | Both | Yes | Non-secret | `24.23.0` and `true`, set in Blueprint; build scripts run `npm ci` themselves |
| `QLEAVES_DATABASE_PROVIDER` | Both | Yes | Non-secret | `postgresql` |
| `QLEAVES_REQUIRE_CATALOGUE` | Both | Yes | Non-secret | `1`; release builds must generate a real catalogue |
| `QLEAVES_WEB_DIST` | API | Yes | Non-secret | `apps/web/dist`; API uses the built shell for SEO responses |
| `PUBLIC_SITE_URL` | Both | Yes | Public configuration | `https://qleaves.qa`, set in Blueprint |
| `ALLOWED_ORIGINS` | API and Static Site build | Yes | Public configuration | `https://qleaves.qa`, set in Blueprint |
| `DATABASE_URL`, `DIRECT_URL` | Static Site build and API | Yes | Secret | Existing production Supabase; use restricted read-only credentials for build |
| `QLEAVES_DATABASE_CA` | Both | Yes | Secret | Existing production Supabase verified CA |
| `SUPABASE_URL` | API | Yes | Public identifier | Existing production Supabase project URL |
| `SUPABASE_SECRET_KEY` | API | Yes | Secret | Existing server key; never expose to Vite |
| `SUPABASE_SERVICE_ROLE_KEY` | API | Legacy fallback only | Secret | Keep only if existing production code/config still requires it; never expose to Vite |
| `SUPABASE_PRODUCT_IMAGE_BUCKET`, `SUPABASE_BLOG_IMAGE_BUCKET` | API | Yes | Non-secret names | Existing production buckets and access model |
| `RATE_LIMIT_SALT` | API | Yes | Secret | Preserve the current production value; do not generate a replacement |
| `DB_POOL_MAX` | API | Optional | Non-secret | Leave unset unless a separately calculated connection budget justifies a bounded value |
| `QLEAVES_STORAGE_MODE` | API | No in production | Non-secret | Production defaults to Supabase Storage and rejects local mode |
| `PORT` | API | Render supplied | Non-secret | Render's listener port; Express binds to `0.0.0.0` |
| `EMAIL_PROVIDER_API_KEY`, `EMAIL_FROM`, `ORDER_NOTIFICATION_EMAIL` | API | As configured | Secret / private | Existing production mail setup |
| `GOOGLE_SHEETS_ID`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_SHEETS_TAB` | API / current Vercel job | If existing job uses them | Secret / private | Preserve existing integration values |
| `FAWRAN_RECIPIENT_NAME`, `FAWRAN_RECIPIENT_IDENTIFIER` | API | If configured | Business configuration | Preserve existing production payment instructions |
| `CRON_SECRET`, `QLEAVES_WORKER_URL` | Existing Vercel job | If required | Secret / private | Keep the existing Vercel worker configuration unchanged |
| `QLEAVES_ADMIN_SEED_PASSWORD`, `QLEAVES_ROTATION_PASSWORD` | One-off admin tooling only | No at runtime | Secret | Do not add to routine Render builds or runtime; use only the separately guarded owner procedure |
| `VITE_QATAR_MAP_URL` | Static Site build | Optional | Public URL | Defaults to `/maps/qatar.pmtiles`; only set if the approved map source intentionally differs |

Authentication sessions and review invitation encryption use existing application secrets and database state. Preserve the current production signing/encryption values wherever the source consumers require them; do not rotate them as part of this host migration. Do not add a Render worker or cron: `vercel.json` still schedules `/api/v1/internal/worker?cleanup=1` daily at `0 3 * * *`. Confirm that existing Vercel production environment and schedule remain active until a separately reviewed job cutover.

## Release checks and order

Run `node scripts/verify-render-production.mjs --api` and `--static` in their respective Render environments. Run `node scripts/verify-render-static-build-parity.mjs` after both services deploy the same commit. The parity verifier checks individual project pages in English and Arabic, product/category/story metadata, sitemap, health, rewrites, assets, redirects, and real 404s. It must be run against the actual production domain before publication; local mock tests are not live verification.

Before release, an owner with Render/Supabase access must verify: the assigned API hostname matches `render.yaml`; API readiness succeeds against the current schema; the Static Site build DB login is read-only and least-privileged; both services use the exact production Supabase project and current secrets; Storage CORS allows the apex origin; Vercel's worker remains unchanged; and DNS/TLS/`www` redirect behavior is correct. Deploy the API first, then the Static Site from the same commit. This repository change does not deploy services, change DNS, modify Supabase, run migrations, or prove the public domain is live on Render.
