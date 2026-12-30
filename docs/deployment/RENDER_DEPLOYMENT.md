# QLeaves Render split deployment (staging blueprint)

## Scope and safety boundary

This blueprint changes only the future Render staging architecture. It does not change `vercel.json`, `api/index.ts`, the Vercel build command, the `qleaves.qa` DNS, production environment variables, Supabase schema, migration history, production data, or the existing Vercel worker. Vercel remains the live deployment until a separately approved migration and cutover.

The intended layout is one free Render Static Site and one separate Node/Express Render Web Service. The API service uses a paid `0.5c-512mb` instance in Singapore, as the previous staging resource did; this patch does not assume a free API can meet availability requirements. Render Static Sites are global-CDN assets and do not consume a web-service compute instance.

All services are configured with manual deploys only. No Render resource is provisioned or deployed by applying these source changes. Do not sync the Blueprint, enter production credentials, attach custom domains, migrate a database, or run a staging worker until the owner/client has approved the paid staging environment.

## Request architecture

| Component | Staging origin | Responsibility |
|---|---|---|
| Static Site | `https://qleaves-staging-web.onrender.com` | Vite files, images, client-side routes, public browser origin |
| API Web Service | `https://qleaves-staging-api.onrender.com` | Express API, readiness checks, dynamic page metadata, sitemap |
| Supabase | A separate staging project | Staging PostgreSQL and Storage only |

The browser continues to request `/api/v1/...` from the Static Site origin. The Render Static Site rewrites `/api/*` to the matching path on the API service. Render's rewrite keeps the browser URL unchanged, so this avoids a frontend cross-origin API configuration and avoids changing existing relative API clients. The `/api/*` route must remain above the SPA fallback.

SEO-sensitive paths are also rewritten to the API service: `/sitemap.xml`, `/ar`, `/about`, `/services`, `/privacy`, `/terms`, `/shipping-returns`, `/shop`, `/green-spaces`, `/green-spaces/*`, `/blog`, `/blog/*` and `/plants/*`. The legacy `/blog` paths receive permanent server-side redirects to the matching `/green-spaces` paths. The API service builds a copy of `apps/web/dist/index.html` and uses it only as the shell for the existing `createPageMetadataRouter`. It does not serve frontend assets. The Static Site remains the only asset host. `/` remains served from the static homepage because Render does not apply rewrite rules to the domain root. To preserve the shared SPA/Vercel contract, the tracked `apps/web/index.html` remains canonical-free. After the Vite build, the Render-only `scripts/prepare-render-static-homepage.mjs` step adds the root canonical, English/Arabic hreflang links and Open Graph URL/locale to the generated `apps/web/dist/index.html` only. The title, description and Organization/WebSite schema already present in the Vite shell are retained. This keeps the existing `Seo.test.tsx` invariant intact and does not affect the Vercel build.

The final `/*` rewrite to the API origin must remain last. Render serves files that exist in the Static Site publish directory before applying rewrite rules; remaining browser page navigations are sent to the API shell fallback. That fallback returns the SPA shell for HTML navigations but preserves 404 responses for missing file-like assets (such as `.js`, `.css`, images and fonts), matching the previous standalone server behavior. Existing files (including Vite assets and `robots.txt`) remain CDN-served.

## Build and runtime details

Both Render services build the same repository commit from the root. They install from `package-lock.json`, run the existing migration checksum/schema gate against the configured staging database, typecheck, generate a fresh required catalogue, and build both workspaces. Both services set `SKIP_INSTALL_DEPS=true` because their build commands invoke `npm ci` explicitly, preventing Render from performing a second automatic dependency installation. The duplicate build is deliberate: the Static Site needs its published `apps/web/dist`, while the API service needs its own `apps/web/dist/index.html` for request-specific SEO rendering. The hashed asset references in both builds must come from the same commit and lockfile; verify product/blog direct routes and their asset loads after every staging deploy.

The existing `QLEAVES_REQUIRE_CATALOGUE=1` release generation is retained. The static build reads the staging database at build time to create the catalogue and homepage bootstrap. The build-time database credentials stay in Render's service environment and must never be exposed through `VITE_` variables or embedded in generated assets. The runtime catalogue continues to read live catalogue data as it does today.

The API service starts with `node apps/api/dist/server.js`, listens on Render's `PORT`, and reports readiness at `/api/v1/ready`. When `QLEAVES_WEB_DIST` is set, startup verifies that the built shell exists, installs the existing security/noindex headers and mounts the page-metadata router. It deliberately does not mount `mountStandaloneStorefront`; assets are not served by the API. Unknown `/api` routes receive JSON 404 responses. Local preview remains on its existing standalone path.

No Render PostgreSQL database or persistent disk is introduced. The existing PostgreSQL `pg` runtime and Supabase project remain the data layer; no Prisma runtime is introduced. The existing migration gate is a read/check gate, not an automatic migration command. Never run migrations or seed commands against production as part of a Render build.

## Staging variables

Set the actual hostnames assigned by Render. The defaults in `render.yaml` assume the two service names above and therefore the corresponding `.onrender.com` subdomains. If Render assigns different slugs, update every matching destination in the Static Site routes and the environment values below before the first deploy.

**Both services:**

- `QLEAVES_STAGING=1`
- `QLEAVES_STAGING_ORIGIN=https://qleaves-staging-web.onrender.com`
- `QLEAVES_STAGING_API_ORIGIN=https://qleaves-staging-api.onrender.com`
- `QLEAVES_STAGING_PROJECT_REF` and `QLEAVES_LIVE_PROJECT_REF`: distinct actual 20-character Supabase project references
- `QLEAVES_DATABASE_PROVIDER=postgresql`
- `QLEAVES_REQUIRE_CATALOGUE=1`
- `QLEAVES_DATABASE_CA`: staging project's verified CA PEM contents
- `DATABASE_URL`: staging Supabase transaction-pooler URL
- `DIRECT_URL`: staging project's direct/session connection URL used by existing release checks
- `SUPABASE_URL=https://<staging-project-ref>.supabase.co`
- `PUBLIC_SITE_URL`: exact Static Site origin (used for staging email/review links)
- `ALLOWED_ORIGINS`: exact Static Site origin only, with no comma-separated production origin
- `NODE_VERSION=24.23.0`

**API service only:**

- `NODE_ENV=production`
- `QLEAVES_WEB_DIST=apps/web/dist`
- `SUPABASE_SECRET_KEY` and `SUPABASE_PRODUCT_IMAGE_BUCKET`: staging project credentials/bucket
- `SUPABASE_BLOG_IMAGE_BUCKET`: a separate private staging blog-image bucket
- `RATE_LIMIT_SALT`: Render-generated, unique to staging
- Optional staging-only Sheets variables: `GOOGLE_SHEETS_ID`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_SHEETS_TAB`, `QLEAVES_STAGING_SHEET_ID`, `QLEAVES_LIVE_SHEET_ID`
- Optional staging email variables: `EMAIL_PROVIDER_API_KEY`, verified `EMAIL_FROM`, and a test-only `ORDER_NOTIFICATION_EMAIL`
- Optional public transfer values only when explicitly approved for staging: `FAWRAN_RECIPIENT_NAME` and `FAWRAN_RECIPIENT_IDENTIFIER`

Use separate test integrations, service-account credentials, Sheet IDs and mail recipients. Do not point staging at the production Sheet or deliver staging orders to the live shop inbox. Do not reuse production Fawran details for a public staging checkout. If a provider is not ready, leave its settings absent so the feature remains unconfigured.

The Static Site build also needs the staging database variables because the existing catalogue generation runs during its build. Keep them as server-side/build environment variables; do not give them a `VITE_` prefix. Do not provide the Static Site with runtime Supabase secret keys, email keys, Google private keys or bank receiving details.

## Origin, cookie, CSRF and upload handling

`ALLOWED_ORIGINS` must contain exactly the Static Site origin. The API's same-origin middleware no longer adds `https://qleaves.qa` and `https://www.qleaves.qa` implicitly when `QLEAVES_STAGING=1`; this prevents the staging allowlist from inheriting live origins. The browser's `Origin` for an admin mutation should be the Static Site origin and must pass the same-origin check.

The session cookie remains host-only (`Domain` is not set), `HttpOnly`, `SameSite=Lax`, and `Secure` in production. The Static Site external rewrite is intended to preserve the same browser-facing host for the cookie. This is not considered proven until staging is live: verify login, session refresh, admin mutation and logout in a real browser, and inspect the browser cookie plus forwarded request/response behavior. Do not weaken cookie flags or CSRF validation to make a proxy issue disappear.

Product image uploads are signed in the API but the browser uploads directly to Supabase Storage. Configure the **staging Storage CORS policy** to allow the exact Static Site origin and the required methods/headers for those signed uploads. The `/api/*` rewrite does not proxy the direct Storage upload. Test create, replace and read flows against the staging bucket.

## Static-site browser security headers

The CDN serves the homepage and ordinary SPA routes directly, so those responses do not pass through Express `setStandaloneHeaders`. The Static Site Blueprint therefore mirrors the existing API/browser policy with `Content-Security-Policy-Report-Only` and `Strict-Transport-Security` response headers. Keep the report-only policy text synchronized with `apps/api/src/standalone-storefront.ts`; do not silently convert it to an enforcing CSP in this hosting patch. The policy permits the existing Supabase browser connection path used by signed product-image uploads and sends violation reports to the same-origin API route. HSTS uses the same one-year `max-age` already set by the standalone API middleware and deliberately does not add `includeSubDomains` or `preload`.

During real staging verification, inspect these headers on the Static Site homepage and on a server-rendered SEO route returned through an external rewrite. Also confirm that the CSP report endpoint is routed through `/api/*` and that report-only violations do not interfere with checkout, maps, image uploads, admin or Arabic rendering.

## SEO and indexing safeguards

Staging responses receive `X-Robots-Tag: noindex, nofollow` from both the Static Site and the API service. The current canonical URL constant and structured data continue to point at `https://qleaves.qa`; this is intentional and does not promote the staging host as a canonical domain. The staged sitemap is generated by the API and likewise uses the production canonical host. Do not submit the staging sitemap or staging URLs to Google Search Console.

The homepage title, description and shared Organization/WebSite schema remain in the static shell; the Render-only post-build step adds its canonical, hreflang and Open Graph URL/locale to the published `dist/index.html`, without changing the tracked SPA source. Product, shop, article and static-page metadata is generated by the API metadata router through the corresponding external rewrites. The `test-test` article's existing noindex/exclusion behavior remains unchanged. Verify response headers, rendered `<title>`, description, robots, canonical, hreflang, JSON-LD, status codes and sitemap XML on the actual staged public URLs before any live SEO work.

After a separately approved production cutover, re-check the live canonical URLs, redirects, robots.txt and sitemap.xml, then use Google Search Console to validate the affected URLs and resubmit the production sitemap where appropriate. The staging-only `X-Robots-Tag` must never be removed from the staging environment as a substitute for a production config.

## Scheduled jobs deliberately deferred

Patch 01 does **not** define or provision a Render Cron service. Keep the current Vercel worker and its schedule unchanged. Add a Render outbox cron only after the separate API and staging integrations have been tested and the owner approves enabling it. At that later stage, `QLEAVES_WORKER_URL` must equal the API origin, not the Static Site origin, and it must use the staging-only `CRON_SECRET`.

Do not enable a storage-cleanup cron. The current cleanup endpoint reports `STORAGE_BACKUP_PENDING` and does not perform an actual sweep, and a complete verified Storage object backup has not been confirmed. A scheduled no-op adds cost without completing cleanup.

Render Blueprint behavior matters when switching away from the old combined service: removing a resource definition from `render.yaml` does not automatically delete the existing resource. If the old `qleaves-staging` web service, `qleaves-staging-outbox` cron or `qleaves-staging-storage-cleanup` cron already exists in the Render workspace, this patch leaves it alone. Before enabling any replacement outbox schedule, inspect whether the old outbox is still running and prevent duplicate processing. Inspect and explicitly approve any later suspension or retirement; do not assume a Blueprint sync removes these resources.

## Verification sequence once the client approves a staging environment

1. Confirm the two service origins, project refs, database URLs, Supabase project and buckets are staging-only. Keep the Render Blueprint on manual sync/deploy.
2. Check `/api/v1/health` and `/api/v1/ready` through the public Static Site's `/api` rewrite and directly on the API service. Confirm the static assets, catalogue JSON and images are served by the Static Site.
3. Run the focused Static Site tests in the build command and `node scripts/verify-render-static-build-parity.mjs` after both services are deployed. Open `/`, `/ar`, `/about`, `/services`, `/privacy`, `/terms`, `/shipping-returns`, `/shop`, `/green-spaces`, a published `/green-spaces/<slug>` and a published `/plants/<slug>` directly. Confirm that `/blog` and `/blog/<slug>` permanently redirect to the corresponding Green Spaces URLs. Verify HTML metadata, canonical and structured data, noindex headers, SPA hydration and asset loading. Check `/sitemap.xml` returns XML with canonical production URLs and a staging noindex header.
4. Verify unknown `/api/...` requests return JSON 404, missing static assets return 404, and the `/review`, `/invoice/...`, `/admin` and checkout SPA routes load as expected.
5. In a real browser, verify admin login/session/mutations/logout, CSRF rejection from an unrelated origin, COD and manual Account Transfer checkout in staging, order processing, invoices, map lookup, signed product upload/replacement, private blog-image authorization, review flows, and any explicitly enabled test-only Sheets/Resend integration.
6. Confirm the Static Site rewrite preserves the browser URL and that cookies, query parameters, POST bodies, response status, `Set-Cookie`, `Cache-Control` and error content survive the proxy. In particular, confirm no admin, checkout, order or invoice response is CDN-cached.
7. Only after all required tests pass should the owner separately approve adding/enabling the Render outbox worker. Never run two worker schedules against the same live database/Sheet.
8. Any production migration, DNS change, Vercel routing change, live worker cutover or GSC validation is a distinct, explicit release decision. This patch does none of those actions.

## Rollback and branch discipline

Keep follow-up Render work on its dedicated branch. Merge this integration into `main` after the full test suite and Vercel compatibility checks pass. Reconcile separately developed feature changes before merging overlapping files or deploying. Vercel continues to read its unchanged `api/index.ts` entry point and `vercel.json`; the Render-only `server.ts` path is separate. A Render rollback is a code/config rollback only and does not undo database changes; no database changes are included here.

## Patch 05 follow-up: Arabic homepage, legacy images and build parity

Render does not apply Static Site rewrite rules to the domain root. The English homepage therefore remains the CDN-served `/` document. The Arabic homepage has a dedicated `/ar` URL, which is rewritten to the API service so the existing `createPageMetadataRouter` can return Arabic HTML, `lang="ar"`, RTL direction, canonical metadata and language alternates before React hydrates. The old `/?lang=ar` URL remains accepted by the existing client language flow and is normalized to `/ar`; other Arabic public pages continue to use their existing `?lang=ar` convention. The static homepage's Arabic `hreflang` alternate points to `/ar`.

The six historical `/media/plants/*.jpg` paths are preserved by exact Static Site rewrites to their existing `.webp` targets. This deliberately rewrites to the WebP path rather than copying WebP bytes into `.jpg` files, so the CDN selects the correct `image/webp` content type. The route test cross-checks every alias against the legacy map in `apps/api/src/standalone-storefront.ts` and verifies that each target exists in `apps/web/public`.

Static Site cache headers now preserve the previous standalone-server policy: hashed `/assets/*` remain immutable for one year, `/catalogue/*` remains short-lived with stale-while-revalidate, and `/media/*` plus `/maps/*` retain a one-day cache. The root document is explicitly set to `no-cache` so a new deploy is revalidated.

The Static Site and API service each build their own `apps/web/dist` shell. They must be deployed from the same commit. After deploying both services, set `QLEAVES_STAGING_ORIGIN` to the exact Static Site `https://<name>.onrender.com` origin and run `node scripts/verify-render-static-build-parity.mjs` from the matching checkout. The check requests `/`, `/ar` and `/shop?lang=ar` through the public Static Site; verifies their expected canonical and language metadata (including that the `lang` query survives the external rewrite); compares the frontend asset URLs and the homepage bootstrap payload (ignoring only the build-time `generatedAt` timestamp); checks the rewritten API health route; confirms that every referenced `/assets/*` file exists on the Static Site; and verifies that all six legacy image URLs return `image/webp`. It uses only public staging URLs and does not require secrets.

For the first manual staging deployment, deploy and verify the API service first, then deploy the Static Site so its rewrites do not expose routes before the API target is available. Keep both services on the same approved commit and keep manual deploys enabled. This check is a staging release gate; it does not authorize provisioning, DNS changes, database migrations, worker activation or production cutover.

## Patch 06: Static catalogue and Render route consistency

The Render Static Site build now verifies the full generated catalogue, the Vite-published catalogue and bootstrap copies, and the JSON bootstrap embedded in `apps/web/dist/index.html`. The post-build check runs after the Render-only homepage metadata preparation. Both the Static Site and API builds run this artifact check, so a missing, malformed, stale or mismatched catalogue cannot pass a local Render build unnoticed.

The generator now reads the catalogue version, published product rows and active category ordering sequentially through one PostgreSQL `REPEATABLE READ` transaction marked `READ ONLY`. This prevents a product or category edit arriving mid-build from producing a catalogue assembled from different database snapshots; it adds no schema change or write privilege.

The post-deploy parity command also requests `/catalogue/catalogue.json` from the Static Site. It requires HTTP success, an `application/json` content type, the configured public 60-second cache plus stale-while-revalidate policy, valid JSON, an exact full-product count, matching `version` and `generatedAt`, and membership/identity agreement for the homepage's selected products. A successful HTML-shell comparison alone is not sufficient.

The Static Site build checks every external rewrite in the first `qleaves-staging-web` service against `QLEAVES_STAGING_API_ORIGIN`. The check also locks the reviewed route order, forwarded paths, six legacy WebP aliases, and the final API catch-all position. If a Render hostname or route is intentionally changed, update the Render configuration and the corresponding reviewed test expectations together. The build fails on silent drift.

### Database build credentials remain a staging prerequisite

The Static Site build still performs read-only migration inspection and public-catalogue SELECT queries using its build environment's PostgreSQL connection values. This patch does not create a database role, grant privileges, add RLS policies, or connect to any database. The collected source reports do not contain the complete active RLS policy definitions needed to author safe privilege SQL. Do not assume that a build-time environment variable is automatically least-privileged. Before a real staging build, separately verify that the Static Site's database login is staging-only, cannot write or perform DDL, is not superuser and does not have `BYPASSRLS`, and can see only the approved published catalogue rows under the actual staging RLS policies. Do not use production credentials, and do not apply speculative grants or policies.

These checks are local build/deployment safeguards only. They do not provision Render resources, deploy services, run migrations, change DNS, alter the production Vercel deployment, or perform production cutover.