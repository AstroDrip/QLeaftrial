# QLeaves project status and changelog

## Prompt 1 / Release 1 — 2026-12-06

Release 1 implementation and local acceptance checks are complete. Checkpoint branch: `codex/release1-storefront`. The source checkpoint is reviewable; production rollout still requires explicit approval and the steps below. Prompts 2 and 3 have not started. No production migration, deployment or push occurred.

| Requirement | Implemented result |
| --- | --- |
| Reusable progress animation | Independent configurable component, provider, demo and 20 tests; original sources archived under reusable-assets/threshold-progress |
| Delivery policy | Removed QAR 150 threshold from active storefront/API/admin policy; staff confirms delivery charges; historical orders preserved |
| Address and payment | Single editable address retains location metadata; confirmation waits for lookup; equal COD/Fawran options; unsent reference clears on COD |
| Categories | Three roots/eight children; one assignment per product, Garden Materials direct-root exception; owner-first association order independent of featured |
| Category consumers | Relation-based API, static catalogue, search, filters, breadcrumbs, homepage navigation and admin controls; legacy database fields retained |
| Shop by Space | Six shared spaces with product associations and admin controls; no invented owner assignments |
| Blog | Public articles, formatted content/images, authenticated editor, draft preview and publication controls; private draft images |
| About and Services | Bilingual owner-approved content; founded 2018; four confirmed maintenance services; Humanizer applied to prose; no invented founding story |
| Mobile homepage grid | Existing baseline fix retained: scope the more-specific auto-fit/220px rule to desktop; keep the two-column rule in shared CSS rather than a lazy shop stylesheet |
| Compatibility | Existing products, Arabic content, zero-price safeguards, media and import preservation covered by regression checks |

Verification: web 59 files / 331 tests passed; PostgreSQL six files / 13 tests passed with all 18 migrations. API 51 files / 308 tests passed. Final root typecheck, production build and Vercel configuration checks passed; existing MapLibre chunk-size warning remains. SQLite schema drift check found no difference.

The workbook-derived isolated copy retained all 124 products, 280 media records, 90 zero prices and seven unpublished Bougainvillea drafts after two imports. Exactly 124 unique category links, no orphan links; Product/ProductMedia/Inventory fields remain unchanged by reconciliation. Public catalogue generation correctly exports 117 published products and their 266 media records, while the other records remain in the database. This validates the supplied snapshot, not current production. The unrelated local development database was not migrated or replaced.

Owner decisions: enforce one category assignment; place four Garden Materials products directly under its root; retain CSV priority for uncertain matches and retain review flags. Remaining owner data: 55 missing entries, five ambiguous names, eleven flagged placements, Garden Materials child list and founder story. None were fabricated. See [category implementation and preservation record](docs/audits/CATEGORY_RECONCILIATION_PLAN_2026-12-06.md).

Humanizer source: https://github.com/blader/humanizer/blob/main/SKILL.md. Additional About/Services requirements came from attachment 8bc4f5d0-17da-4ef8-b2fa-0189332ae64b.

Current migration files: SQLite `20261206130000_release1_content_discovery` and `20261206160000_category_hierarchy`; PostgreSQL `9g_release1_content_discovery` and `9h_category_hierarchy`. Both providers were tested only on isolated fixtures. Production needs an approved migration/import, private blog bucket configuration and deployment.

Final native Edge QA: 30 English and 18 Arabic route/viewport checks at 390, 768 and 1440px. No horizontal overflow or broken images. Mobile home/shop/category/related products use two columns; blog uses 1/2/3 columns across phone/tablet/desktop. Checkout confirms selected locations, clears the unsent Fawran reference on COD and gives both payment options equal widths at every tested size. Mobile About/Services and desktop Arabic Services screenshots were inspected. Evidence remains local under `test-results/release1/metrics-final-en.json`, `metrics-final-ar.json` and screenshots. No Playwright was run. Test content and orders used disposable fixtures only.

Checkpoint scope: ready for code review and a user-controlled push to this branch. A production-triggering merge/push is not approved: apply the reviewed migrations/import and configure private blog storage through the rollout checklist first. Founder story, missing owner products and ambiguous matches remain owner inputs; Prompts 2 and 3 remain untouched.

## Historical audit records

The records below describe earlier baselines and policies. Their delivery-threshold statements and pending-work statuses are superseded by the Release 1 record above. Baseline for this release: main at 50d68ce.

## Continuation: repository changed during the audit

On continuation, HEAD was `ec6a4b7` (`fawran`, author AstroDrip), and the working tree was clean. This commit was made outside this audit's tool actions. It includes this audit's earlier changes plus removal of PAYMENT_LINK, a COD/Fawran radio selector, altered admin payment semantics, schema edits and `9f_remove_payment_link`. The local tracking ref also points to that commit; this agent did not commit, push or deploy it.

The new migration removes an enum value and drops `Order.paymentUrl`. It guards against existing PAYMENT_LINK orders. It was **not applied by this audit**. The owner's earlier “15 migrations up to date” confirmation applies to the original baseline and cannot establish the status of this new sixteenth migration. Do not deploy or migrate based solely on the earlier confirmation.

Current checks initially failed because `AdminOrdersPage.tsx` contained a truncated conditional and half of a WhatsApp handler. The continuation restores the missing handler and existing COD payment control from `1930dfc`, preserving the new Fawran reference display. Checkout's unreachable PAYMENT_LINK payload branch is removed. Fawran UI tests now select the radio button rather than the removed dropdown. No payment transition policy or migration was rewritten by this audit.

Earlier suite results below apply to the audit changes on the `1930dfc` baseline. Current-HEAD follow-up results are recorded separately; older passes do not certify the intervening payment/schema changes.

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
- API baseline Vitest: **47 files / 295 tests passed**. The default web-worker run saturated the host and was stopped; rerun with `--maxWorkers=2` passed **56 files / 317 tests**.
- `npm run build`: passed (API TypeScript and Vite production frontend). Existing MapLibre bundle-size warning remains.
- Final `npm run typecheck`: passed; entry compile with `--strict false`: passed, with an empty diagnostic log after the two explicit comparisons.
- `npm run verify:vercel-config` and `git diff --check`: passed.
- Five new shopping evidence journeys passed at 320x740, 390x844, 430x932, 768x1024, 1440x900; open shop controls passed the unfiltered overlap audit at 360/430/720/1280 in EN and AR. Category whole-card/glide tests passed in both languages. Full browser run: **109 passed, 12 skipped, 2 failed**. Skips partition widths between projects. Failures were a 30-second checkout recovery timeout and a crossfade intermediate-frame assertion.
- After the intervening commit and admin syntax repair, the focused browser rerun passed both previous failures (including EN/AR crossfade), mixed-language search/sort/price filtering and permanent declined deletion: **5 passed, 1 failed**. The added checkout-validation test timed out waiting for the written-address fallback checkbox. This is unresolved test setup/availability evidence, not a confirmed checkout defect. No further browser execution is authorized.
- Added inventory test passed with the existing lifecycle tests: **3/3 passed**, including partial sourcing and repeated delivery. Notification tests passed **9/9**. A loaded-machine outbox run exceeded its 2-second response assertion and cascaded into cleanup timeouts; isolated rerun passed **5/5** without changing assertions.
- Current `ec6a4b7` plus local repairs: `npm run typecheck` passed. Earlier build and PostgreSQL results do not certify the new migration or changed payment policy. Legacy API tests still reference PAYMENT_LINK/FAILED, and PostgreSQL tests expect 15 migrations; these need reconciliation with the separately introduced policy before claiming current full-suite readiness.
- Screenshots: `apps/web/test-results/`, fixture-only data, ignored by Git. Original reference image was not supplied, so no pixel comparison to it is claimed.

## Dated change log

### 2026-12-05 — repository audit and restoration

| Files | Why / behavior | Verification |
| --- | --- | --- |
| `PROJECT_STATUS_AND_CHANGELOG.md` | Persistent baseline, owner-confirmed history, architecture, requirements and outstanding work | Source/history inspection and executed results recorded progressively |
| `apps/web/src/features/home/home.css` | Keep auto-fit on desktop; stop overriding compact mobile grid | Before-fix 390px failure; requested mobile widths and tablet/desktop shelf checks passed |
| `apps/web/src/styles/global.css`, `features/catalog/catalog.css` | Move two-column <=860px rule into shared styles, independent of lazy shop CSS | Home/catalogue/category/search/direct product coverage |
| `apps/api/src/modules/notifications/outbox.ts` | Explicit boolean discriminant narrowing in both success branches; no runtime workflow change | Strict/non-strict compile and existing outbox tests |
| `apps/web/e2e/responsive-shelves.spec.ts` | Assert two mobile columns, equal widths, no overflow; add 360/414 widths and exact primary heights; EN/AR screenshots | Before-fix test failed as expected |
| `apps/web/e2e/audit-coverage.spec.ts` | Add five viewport shopping/cart screenshots and open-control EN/AR overlap checks | 13 checks passed against isolated API |
| `apps/web/e2e/audit-workflows.spec.ts` | Additional browser search/sort/price, checkout rejection and admin deletion evidence | Search/deletion passed; checkout fallback wait failed; later fallback screenshot test not run |
| `apps/api/tests/reseller-inventory.test.ts` | Verify partial receipts, failed premature delivery rollback, receipt replay and repeated delivery produce one fulfilment | All 3 lifecycle tests passed against disposable SQLite |
| `apps/api/scripts/e2e-server.ts` | Explicitly blank inherited Sheets credentials in test harness | Previously outbound fetch was blocked but local credentials could still enable attempted auth; follow-up run verifies disabled integration |

## Next-session and deployment instructions

1. Read this document first and inspect `git status`. Initial audit changes were included in external commit `ec6a4b7`; continuation repairs/documentation are local and uncommitted. Do not use Playwright unless the owner explicitly reauthorizes it.
2. Review the compact mobile screenshots and confirm the intended appearance. No desktop redesign or fake fifth card was introduced.
3. Obtain explicit approval before committing/pushing/deploying. Once approved, commit only intended source/tests/documentation; exclude local logs, test results, databases, secrets and backups.
4. Do not release the combined payment/schema commit solely on baseline results. First reconcile its changed payment policy/tests and obtain a separately authorized plan for `9f_remove_payment_link`; its production status is unknown. The earlier 15 migrations were owner-confirmed applied. Do not run `supabase:deploy`, reset, seed or baseline in this task. The Vercel build checks migration history and will block if the new migration is absent. Alternatively, prepare a separately reviewed UI/outbox-only release from the known baseline without the new schema change.
5. Verify the resulting deployment commit/Ready state, run read-only public homepage/shop/product/admin-login and mobile checks, and inspect build/function logs. Do not place a real order or change inventory to smoke-test.
6. Separately authorize service configuration/delivery checks for business email, outbox schedule and Sheets; confirm the client's invoice format and Fawran correction policy.
7. Obtain additional genuine product photography and investigate Qatar connectivity using actual regional evidence. Preserve the existing backup.

## Audit limits

### Final continuation checks (no Playwright)

- `npm run build`: **passed** on `ec6a4b7` plus local repairs; existing MapLibre chunk-size warning remains.
- `npm run test -w @qleaves/web -- src/features/admin/AdminOrdersPage.test.tsx src/features/checkout/CheckoutPage.test.tsx --maxWorkers=2`: **2 files / 20 tests passed**, including Fawran radio selection, written-address fallback, duplicate submission recovery and admin payment controls.
- `git diff --check`: **passed** (only Windows line-ending notices).
- No additional browser test was run after the owner's prohibition. The unresolved browser fallback-wait failure remains documented; passing component coverage does not erase that result.
- Release readiness remains conditional on separately reviewing the intervening payment policy/schema changes and the new migration. No migration or deployment is authorized by this report.

- Graphify skill inspected; no existing graph or graphify executable found. Direct repository evidence was used.
- No production database writes, real orders/payments, external messages, configuration changes, pushes or deployments were performed by this agent.
- No production Vercel dashboard/log verification, real email/Sheets delivery, Qatar-network testing or physical-device GPS testing was performed.
- Continuation repaired the truncated admin payment/WhatsApp JSX, retained the COD paid/unpaid action, removed the unreachable checkout PAYMENT_LINK payload branch, and updated two Fawran test selectors for the new radio control. These are local edits after `ec6a4b7`.
