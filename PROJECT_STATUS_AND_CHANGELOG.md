# QLeaves project status and changelog

Audit date: 2026-12-05 (Asia/Calcutta). Work in progress; unexecuted checks are not passes.

## Baseline

- Repository: AstroDrip/QLeaftrial; local branch `main`, commit `1930dfc` (Harden QLeaves orders, inventory and release readiness).
- Initial working tree clean. Local tracking ref `origin/main` matches HEAD; remote freshness and deployed commit have not been independently verified.
- Node 24.19.0, npm 11.17.0; installed dependencies present.
- React 19 / Vite 7 / TypeScript storefront in `apps/web`; Express 5 / Prisma 6 API in `apps/api`; npm workspaces. SQLite local/test schema and PostgreSQL production schema are separate.
- `api/index.ts` is Vercel's Express entry; `vercel.json` serves static web output and routes API requests to the function in bom1. Render configuration is staging, with automatic deployment disabled.
- Existing Vitest suites, throwaway SQLite integration database, isolated PostgreSQL suite, and Playwright Chrome journeys. No lint script in root or either workspace.
- Production writes, migrations, orders, payments, environment changes, pushes and deployments are excluded from this task.

## Production status supplied by the owner

These are handover facts, not independently repeated operations: Vercel Ready; homepage, product pages, cart and admin login manually working; SUPABASE_URL corrected locally and in Vercel Production; `9d_manual_fawran` and `9e_reseller_inventory` applied; Prisma reported 15 migrations and “Database schema is up to date!”. Do not reapply migrations.

Backup: `%USERPROFILE%/Documents/QLeavesBackups/qleaves-pre-migration-20261205-035532.json.gz`. Owner reports isolated restore verification of 14 tables, 562 records and 13 migration-history records, including normalized fingerprints. Unencrypted; preserve it and never publish contents.

Known live issue supplied by owner: oversized one-column mobile New Arrivals cards. No reference image was included with the attached text; comparison will use the explicit two-column requirement and Git evidence.

## History investigation

`1930dfc` added `.product-grid.home-shelf-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); }` in `apps/web/src/features/home/home.css`. Its two-class specificity overrides the existing mobile `.product-grid` two-column rule in `catalog.css`; two 220px columns cannot fit a phone. Earlier home shelves used the shared product grid. The added test only checked occupied tracks <= products and no overflow, so a single column passed.

The two-column rule dates to `77af368`. It was in the lazy-loaded `CatalogPage` stylesheet, making other routes depend on shop CSS loading. This audit moves it into shared CSS and limits the homepage `auto-fit` override to widths above 860px. Catalogue/category/search use the shared `.product-grid`; the high-specificity regression was specific to home shelves. Related products also benefit from the shared rule on direct visits.

Other history anchors (repository evidence, not deployment attestations):

| Commit | Decision/change |
| --- | --- |
| `052d1ae` | Static-first home/shop catalogue fallback |
| `0ea02f0` | Real-product shopping shelves and About introduction |
| `a193e5c` | Two whole category cards on mobile/tablet, four on desktop |
| `5110694` | Photo crossfade/slideshow |
| `6572d3f` | Online plant store wording, category order, delivery charge to confirm below 150 QAR |
| `a48f627` | Session/daily seeded home shelf and photo variety |
| `a335fee` | Demo 99 QAR prices become zero/Price coming soon, published intentionally |
| `549fc29` | Safe test API and customer/admin browser journeys |
| `9c50eae` | Expanded Plant Care advice |
| `da2180b` | Invoice layout and historical forensic audit |
| `1930dfc` | Reseller reservations, manual Fawran, release hardening; also introduced the mobile regression |

The old forensic report describes checkout stock deductions and pending migrations that are no longer current. Current code reserves on staff acceptance, not checkout; the owner's migration confirmation supersedes older pending-migration notes.

## Project overview and original goals

QLeaves is a bilingual online plant store serving Qatar. Preserve the QLeaves identity, product-first photography, uppercase navigation, compact shopping cards, useful motion, and practical mobile use. Blozem was an experience reference, not permission to copy branding. No redesign, invented care facts, unrelated imagery or fabricated catalogue entries.

The original workflow is guest shopping, search/filtering, persistent cart, delivery throughout Qatar with location selection, COD and manually verified Fawran, clear success/error recovery, and a simple admin with Pending / Confirmed / Cancelled / Delivered groups. Confirmed includes Preparing and Out for Delivery. Orders can exceed available reseller stock; shortages must remain visible. Zero prices mean unpublished pricing, never free purchases. Free delivery starts at 150 QAR; below that, staff confirms the charge. WhatsApp is admin-triggered. Email must reach `qleaves.qa@gmail.com`. Online card payments remain future scope.

### Architecture and ownership

- `apps/web/src/app`: providers, language, routing and lazy route prefetch; React Query handles server state, Zustand handles cart/submission state.
- `features/home`, `catalog`, `cart`, `checkout`, `map`, `admin`, `invoice`, `reviews`, `legal`: storefront and back office. Global design tokens/fonts/styles plus feature CSS.
- `apps/api/src/routes.ts`: products/catalogue, orders/invoices, authentication, admin product/settings, reviews, notifications, Sheets, geo, SEO/security. Express error middleware returns customer-safe errors and request identifiers.
- `apps/api/src/modules/orders`: transactional ordering, idempotency, inventory allocation, status/payment transitions and public invoice authorization.
- `apps/api/prisma/schema.prisma` and `postgresql/schema.prisma`: parallel application models. Orders have unique order numbers/idempotency keys; outbox has unique dedupe keys; ordered product deletion is restricted. Order lines/location/outbox cascade with eligible order deletion; audit records preserve deletion events.
- `apps/api/prisma/catalog*.json`, import scripts, `scripts/catalogue`, `docs/catalogue`: source catalogue, photo processing/mapping and historical coverage reports. `apps/web/bootstrap/home-fallback.json` is a home subset, not the full catalogue.
- Vercel serves generated static assets and same-origin `/api/v1`; Supabase supplies production PostgreSQL and image storage. `DATABASE_URL`, `DIRECT_URL`, `SUPABASE_URL`, and `BACKUP_DATABASE_URL` have different purposes. Do not interchange them.
- MapLibre/PMTiles and a local Qatar place index provide the dark map and geocoding. This is not an unconfigured external map API: map tiles/fonts and Qatar boundaries are repository assets.
- `scripts/verify-vercel-*`, schema readiness checks and serverless entry tests protect release configuration. The full `vercel-build` reads database state and generates catalogue data; it was intentionally not run in this audit.

## Requirements audit

“Implemented but not verified” below means source evidence exists but the stated real-world behavior or production state is not established. Local test results are recorded separately; they do not prove production integration health.

| Requirement | Classification and evidence | Outstanding verification/work |
| --- | --- | --- |
| A. Branding, navigation, hero, footer, responsive storefront | Implemented; existing QLeaves components and local fonts retained. Mobile regression reproduced and fixed locally. | Browser/visual results below; owner visual acceptance and live deployment still pending. |
| A. Loading/error/empty states and accessibility | Implemented: route errors, skip link, labelled controls, keyboard tabs, reduced motion, localized states. | Browser overlap checks cover selected states; not a formal WCAG certification or exhaustive assistive-technology audit. |
| B. Static-first home | Implemented and browser-tested by existing slow/failing API journeys; inline bootstrap avoids waiting for API. | Production network/cold-start behavior from Qatar unverified. |
| B. Photos, loading and fallback | Implemented: responsive WebP variants, lazy images, stable square card containers, fallback components, photo keys. | Genuine additional views and licensing/product-name review remain content work. No new external images added. |
| C. Category order | Implemented: shared `lib/shop-categories.ts` lists Indoor, Tabletop, Gift, Outdoor, Pots, Accessories. | Category images have existing Unsplash attribution records; no fresh license assurance inferred. |
| C. Carousel whole cards, jitter, fifth blank slot | Existing whole-card rail and prior snap/glide hardening; desktop four cards and mobile two tested by `category-rail.spec.ts`. | No fake category added. Intentional existing carousel clones are aria-hidden/tab-excluded; they are not duplicate catalogue records. |
| D. Mobile two columns | Verified defect and local fix; test failed before change at 390px (received one, expected two). | Deploy only after approval. All requested widths covered by strengthened shelf test. |
| D. No blank desktop product track | Existing home `auto-fit` collapses unused columns; retained only on desktop. | Regression test checks occupied tracks never exceed actual cards, across wide desktop sizes. |
| D. Ordering and variety | Implemented: shared `home-shelves.ts`, newest-first pools, seeded session/day variation, no product twice across shelves, no Accessories in New Arrivals. | Actual live product ordering/count not independently queried. |
| D. Zero price | Implemented: `forSale`, cart guards and server price validation; published zero-price listings stay visible as Price coming soon. | Existing price-coming-soon and order integrity tests cover purchase denial. |
| E. Three relevant photographs | Partially implemented: gallery supports three distinct photos and crossfade; catalogue has many single-photo products. | Obtain genuine matching views; do not duplicate images to meet a count. |
| E. Descriptions and Plant Care icons/advice | Implemented: product data, PlantCare and care guides, bilingual unit/browser coverage. | Botanical accuracy and ownership/licensing of externally sourced historical assets require owner/content review. |
| E. Direct product fallback | Implemented: static/cached catalogue converts to full detail and retries live fetch; authoritative 404 removes stale product. | Product recovery browser tests cover cold direct visits, failures, malformed JSON and recovery. |
| F. Search | Implemented: shared English case/accent folding, Arabic normalization and mixed-script tokenization across names, aliases, scientific name, category and descriptions. | API/unit and browser coverage recorded below. |
| F. Sort/price controls | Implemented: sort and predefined price ranges, not separate From/To inputs. | Literal custom min/max input requirement is not implemented; don't invent a UI redesign. |
| G. Cart | Implemented: side sheet, quantity edits/removal, localStorage persistence, price guard, subtotal, empty transition, delivery progress. | Local browser/component coverage; actual mobile device feel remains owner acceptance. |
| H. Qatar checkout/map | Implemented: GPS/search/pin, address confirmation, municipality boundary validation, manual fallback, admin location. | Real-device GPS accuracy/permissions not tested; map journeys use local test data. |
| H. Reliable submission | Implemented: required validation, idempotency key/fingerprint, pending submission persistence, recovery after lost response, friendly failures, no cart clearing before accepted order. | No real order placed. Tests use mocks/disposable API only. |
| I. COD/Fawran | Implemented: manual reference, pending/paid/failed, admin verification metadata and delivery-fee gate. Selecting Fawran does not mark paid. | Production recipient details not verified. |
| I. Correct/resubmit rejected Fawran reference | Partially implemented: first reference submission exists, but only when PENDING, reference null and delivery charge resolved. FAILED or an existing wrong reference cannot be corrected by customer. | Requires an explicit correction/audit workflow decision; preserve verified records and concurrency guards. |
| I. Card gateway | Not implemented; future scope per owner. | External gateway/provider and policy required. |
| J. Admin grouping/payments/invoices | Implemented: four order groups, Confirmed includes preparation/dispatch, payment indicators, details, signed public invoice. | A distinct simple Payments page is not present; existing per-order controls and invoice payment filters remain. |
| J. Clear Declined | Implemented as permanent eligible deletion, with count confirmation and audit record. Paid/refund/accounting-follow-up orders intentionally protected. | Existing isolated lifecycle tests cover actual deletion vs retention. Do not remove financial safeguards. |
| K. Reseller inventory | Implemented: checkout accepts shortages; acceptance reserves available units; receipt IDs dedupe sourcing; cancel releases held units once; delivery records fulfilment. | Partial allocation exists; partial dispatch is not a separate workflow (dispatch requires all requested stock). |
| K. Concurrency/audit | Implemented and tested on isolated PostgreSQL: conditional quantity/status writes, deterministic ordering, transaction boundaries, inventory movements. | No production stock touched; see test outcomes. |
| L. Invoice/Sheets | Implemented: invoice numbers derive from unique order numbers; signed invoice links; service-account Sheets adapter; delivered+paid orders qualify; outbox retry/status. | Production credentials, destination access and actual sync unverified. Existing November layout/columns supersede “merely planned”, but client acceptance of invoice format remains unconfirmed. |
| M. Email | Implemented outbox with leases, retries, provider idempotency, five-second timeout and admin retry. Recipient comes from environment, not hardcoded test recipient. | Verify Vercel business recipient, verified sender, provider key and delivery in an authorized service check. No email sent. |
| M. WhatsApp | Implemented admin-triggered message links with order/payment wording. | No messages sent; end-to-end delivery unverified. |
| M. Notification TypeScript | Reproduced only under non-strict compilation. Explicit `result.ok === true` fixes discriminant narrowing without new casts/ignores. | Strict and non-strict compile results below. |
| N. Reliability/deployment | Implemented static fallbacks, request timeout/retry, same-origin API, readiness/schema gates, bounded DB pool, durable outbox. | No claim that Qatar intermittent connectivity is resolved; need geographically relevant telemetry and deployment logs. |

## Current issues and remaining work

Local-only configuration inspection (presence booleans and recipient comparison, no values logged): email key, sender, business recipient and all three Sheets settings are present; recipient matches `qleaves.qa@gmail.com`. Local Fawran recipient name/identifier are absent. This does not establish the Vercel environment or validate credentials. No service calls were made with these settings.

Catalogue measured from `apps/api/prisma/catalog.json` using the application's `distinctPhotos`/`photoIdentity`: **124 products, 280 media variants, 140 distinct photographs; 109 products have one photo, 14 have two, 1 has three**. The committed home bootstrap contains 35 products. Neither count is asserted as the current production count. `docs/catalogue/launch-photo-coverage.md` separately records 117 published listings on its historical measurement; that was not repeated here.

| Severity | Issue / evidence / component | Cause and recommended action | Required verification |
| --- | --- | --- | --- |
| High, fixed locally | Single-column mobile home shelves; `home.css` override introduced in `1930dfc` | Proven CSS specificity + 220px minimum; scope desktop override and share mobile rule globally | Before/after Playwright at 320/360/375/390/414/430, tablet and desktop; deploy approved code |
| Medium, fixed locally | TS2339 in notification outbox under non-strict compiler | Truthiness fails to narrow false branch when strict null checking is off; explicit discriminant comparison | Strict workspace/entry and non-strict entry compile plus notification tests |
| High operational, unverified | Business email delivery and worker scheduling | Code reads env; Vercel cron is daily, with best-effort post-response/admin sweeps. Daily fallback can delay retries when no traffic | Authorized dashboard review of recipient/sender and scheduling; controlled notification only with approval |
| Medium | Wrong/rejected Fawran reference correction unavailable (`invoice.routes.ts`) | Existing-reference/null and PENDING gates; implement explicit correction policy with immutable history | Isolated tests for pending/failed/paid/cancelled, replay/race behavior |
| Medium | Production Sheets operation and invoice client acceptance unknown | Adapter/layout exist; no external credential/delivery proof | Owner acceptance and authorized isolated service validation |
| Medium content | Most products lack three views; historical uncertain names | Limited genuine assets, not a slideshow defect | Product-by-product photo/name/licensing review; no arbitrary substitution |
| Medium operational | Qatar intermittent loading not independently reproduced | Possible network/cold-start causes remain hypotheses | Qatar mobile-network timing, public error metrics, DNS/CDN/API diagnostics |
| Low/technical debt | Existing broad `any` in some dual-provider modules; map bundle exceeds 500kB warning | Existing typing and MapLibre footprint | Separate focused typing/performance work; no suppression added here |
| Low tooling | No lint script/configured lint gate | Package scripts omit lint | Agree lint adoption separately; do not report lint passed |

## Completed local work and test evidence

- Before-fix Playwright at 390x844 failed exactly on two-column assertion: Expected 2, Received 1 (`audit-grid-before.log`).
- Baseline strict `npm run typecheck` passed. Non-strict entry compile reproduced outbox TS2339 errors (`audit-nonstrict-before.log`), matching the old reported messages. This explains how different compiler stages can disagree; actual Vercel deployment logs/commit were unavailable, so the exact historical stage is not asserted.
- `npm run test:pg -w @qleaves/api`: **4 files / 11 tests passed**, temporary PostgreSQL 17 on loopback. Setup applies the schema migrations only inside that disposable database and removes it afterward; no production migration command was run.
- Initial sandboxed tests encountered loopback `EACCES` and were stopped. Re-runs use approved local process/network access with disposable databases. These initial failures are environment restrictions, not recorded as application passes.
- API baseline Vitest: **47 files / 295 tests passed**. The default web-worker run saturated the host and was stopped; the same web suite is rerunning with `--maxWorkers=2`.
- `npm run build`: passed (API TypeScript and Vite production frontend). Existing MapLibre bundle-size warning remains.
- Final `npm run typecheck`: passed; entry compile with `--strict false`: passed, with an empty diagnostic log after the two explicit comparisons.
- `npm run verify:vercel-config` and `git diff --check`: passed.
- Five new shopping evidence journeys passed at 320x740, 390x844, 430x932, 768x1024, 1440x900; open shop controls passed the unfiltered overlap audit at 360/430/720/1280 in EN and AR. Category whole-card/glide tests passed in both languages. Full suite still running; one dropped-response journey hit its overall 30-second test limit and requires isolated rerun.
- Screenshots: `apps/web/test-results/`, fixture-only data, ignored by Git. Original reference image was not supplied, so no pixel comparison to it is claimed.

## Dated change log

### 2026-12-05 — repository audit and restoration

| Files | Why / behavior | Verification |
| --- | --- | --- |
| `PROJECT_STATUS_AND_CHANGELOG.md` | Persistent baseline, owner-confirmed history, architecture, requirements and outstanding work | Source/history inspection and executed results recorded progressively |
| `apps/web/src/features/home/home.css` | Keep auto-fit on desktop; stop overriding compact mobile grid | Reproduced failing 390px assertion before fix; expanded browser matrix pending |
| `apps/web/src/styles/global.css`, `features/catalog/catalog.css` | Move two-column <=860px rule into shared styles, independent of lazy shop CSS | Home/catalogue/category/search/direct product coverage |
| `apps/api/src/modules/notifications/outbox.ts` | Explicit boolean discriminant narrowing in both success branches; no runtime workflow change | Strict/non-strict compile and existing outbox tests |
| `apps/web/e2e/responsive-shelves.spec.ts` | Assert two mobile columns, equal widths, no overflow; add 360/414 widths and exact primary heights; EN/AR screenshots | Before-fix test failed as expected |
| `apps/web/e2e/audit-coverage.spec.ts` | Add five viewport shopping/cart screenshots and open-control EN/AR overlap checks | Run against existing isolated API; results pending |
| `apps/web/e2e/audit-workflows.spec.ts` | Additional browser search/sort/price, checkout rejection and admin deletion evidence | Isolated fixture API only; pending run |
| `apps/api/tests/reseller-inventory.test.ts` | Verify partial receipts, failed premature delivery rollback, receipt replay and repeated delivery produce one fulfilment | Disposable SQLite test DB; pending targeted run |
| `apps/api/scripts/e2e-server.ts` | Explicitly blank inherited Sheets credentials in test harness | Previously outbound fetch was blocked but local credentials could still enable attempted auth; follow-up run verifies disabled integration |

## Next-session and deployment instructions

1. Read this document first and inspect `git status`; these changes are local and uncommitted. Review the final test section before release.
2. Review the compact mobile screenshots and confirm the intended appearance. No desktop redesign or fake fifth card was introduced.
3. Obtain explicit approval before committing/pushing/deploying. Once approved, commit only intended source/tests/documentation; exclude local logs, test results, databases, secrets and backups.
4. Release through the existing Vercel pipeline. Do not run `supabase:deploy`, reset, seed or baseline: the production migrations are already applied. The configured build checks schema status and creates the static catalogue without migration deployment.
5. Verify the resulting deployment commit/Ready state, run read-only public homepage/shop/product/admin-login and mobile checks, and inspect build/function logs. Do not place a real order or change inventory to smoke-test.
6. Separately authorize service configuration/delivery checks for business email, outbox schedule and Sheets; confirm the client's invoice format and Fawran correction policy.
7. Obtain additional genuine product photography and investigate Qatar connectivity using actual regional evidence. Preserve the existing backup.

## Checks and changes in progress

- No implementation modifications yet. Browser, unit, integration, build and type checks pending.
- Graphify skill inspected; no existing graph or graphify executable found. Direct repository evidence remains authoritative.
