# PostgreSQL-only candidate — current workstream

## Admin product cleanup — local candidate, 2026-12-15

Starting at local `main` commit `798565b`, the existing General/Media/Care editor and photo workflows are retained. Shop by Space, the offers shelf and old compare-price display are removed from active UI and APIs. Cost, compare-at price, pot-included and standalone placement fields are removed from active product contracts and import/fixture data; the normal selling price, category hierarchy, photo associations and zero-price ordering safeguards remain. Historical source data and SQL remain recoverable in Git. The committed homepage fallback and legacy catalogue inputs were cleaned only of retired fields; all other data was compared for equality.

New forward-only PostgreSQL migration `9l_remove_obsolete_product_fields` drops the four obsolete columns and `ProductSpace`. This is destructive to those old values. Preserve an exact verified pre-migration backup and rehearse restoration before any separately approved production migration; an old application build cannot safely be restored by code rollback alone. The local backup/restore comparison checks retained rows and explicitly accounts for these deletions. Historical migrations were not changed. Production, deployment, Git push and commit were not touched.

Local verification: 439 API and 381 frontend tests passed before one additional retired-field rejection test was added; that test's file passed separately. Migration, pre-cleanup boundary and backup recovery rehearsals passed on disposable PostgreSQL. Responsive browser emulation passed 12 checks with one intentional desktop skip, covering iPhone, Android and desktop; nine additional iPhone, Android and desktop photo-framing, replacement and first-photo journeys passed. Phone layout was visually inspected with synthetic local data. Physical devices and production integrations were not tested. Typechecks, local Vercel configuration check and build passed. The original HTML design prototype was not located in the available files, so exact comparison against it remains unverified.

The P01 foundation, P02 runtime and P03 operational tooling passed their targeted local checks. This completion candidate ports the remaining fixture/content consumers, removes active ORM and SQLite packages, and changes local/test initialization to disposable PostgreSQL 17. The original candidate was subsequently reported as passing 23 verification checks; the reconciled integration checkout must be validated separately. Keep all historical SQL and `_prisma_migrations` unchanged. No schema or data change is requested. Earlier Prisma-based commands in the historical record are superseded for this candidate. Automatic remote migration is intentionally disabled; future production SQL requires separate review and owner approval.

# QLeaves — project record, requirements and release procedure

**Current checkpoint: 2026-12-13, takeover and repository housekeeping; production release NOT complete.** Read the current checkpoint below before historical instructions. This is the single project history and requirements record. It summarizes decisions; it is not a verbatim conversation archive. Git preserves committed changes, but a reason absent from the available record must not be invented. Technical setup guides remain under `docs/deployment`, `docs/catalogue` and `docs/maps`. Production PostgreSQL and Storage are authoritative; this repository and its SQLite copy are not current production backups.

## Current checkpoint — December 13, 2026

**Framing exception:** owner subsequently authorized agent-run tests/builds for the React Advanced Cropper integration only. See the final framing verification follow-up. The broader release restriction remains.

- Baseline `main`: `28711e62dbd9304b049b5db853e052a9752ddc48`. The owner reports this was pushed. The housekeeping edits described below are subsequent local changes, not committed, pushed, deployed or application-tested by the takeover agent. Do not mistake HEAD alone for the current working-tree contents.
- Owner reports 911 successful application tests and 15 skips before takeover. Treat this as historical owner-reported evidence, not a fresh exact-tree run. The owner explicitly retains responsibility for running tests, typechecks, builds and browser verification; the agent must not run these without new authorization. Read-only source review and housekeeping integrity checks are allowed. Do not alter normal `.env`, local database activation or configuration isolation.
- Corrected three-stage release **Stage 1 passed**. Saved report: `%USERPROFILE%/QLeaves-Private-Backups/qleaves-release-20261213-004114-936/prepare-verification.txt`. It verified 900 baseline paths, accepted 10 CRLF-equivalent migration/lock files, generated both clients, passed typechecks/tool checks, runtime catalogue checks, build and restore/upgrade rehearsal. All 31 SQLite migrations were applied; 193 products were present. Original environment/SQLite fingerprints were unchanged.
- At that inspection production had 193 products, 322 media rows, 11 categories, 191 product-category links, 18 protected tables, 20 applied migrations and only `9k_catalogue_photo_framing` pending. Two published products had no category; identify and ask for owner placement rather than guessing. Production ordering was still enabled. These are dated observations, not guaranteed live counts.
- The production schema comparison's exit 2 was expected: the reviewed missing nullable `ProductMedia.catalogueCrop` column. Application-row backup contained 883 rows across 18 tables; restoration and upgrade comparison passed. Production was NOT modified. Do not replay older inventory/archive release instructions from sections below.
- Native schema/ACL archive was skipped because `pg_dump` was not on PATH. Both executables exist under `C:/Program Files/PostgreSQL/17/bin`; explicit executable paths avoid permanent PATH changes. A December 11 archive exists but does not prove current schema/permission coverage. Storage metadata counted 53 objects, not backed-up file bytes. Owner says earlier downloaded Storage files were deleted and asks to leave them alone; no current Storage-byte backup is confirmed. Before release, explain and resolve backup coverage with the owner; do not silently waive it or recreate downloads without agreement.
- Existing corrected runner is outside Git at `%USERPROFILE%/Desktop/qleaves-three-stage-release-corrected`. Its source manifest and receipt are pinned to the exact old 900-path baseline. Housekeeping removals invalidate that source gate. **Do not run old Stage 2 blindly, weaken its gate, or edit its receipt to claim the cleaned tree passed.** Reconcile the changed file set, preserve strict SQL checksums, and have the owner verify the final candidate before release.
- Remaining gates: dependency compatibility/security disposition, credential-review closure, current recovery coverage, Vercel deployed SHA/configuration/rollback evidence, maintenance freeze, authorized 9k migration and row comparison, deployment, approved live integrations and physical-device/performance acceptance. No production migration, deployment, password rotation, message sending or real order is authorized by this record.

### Takeover candidate checkpoint — December 13, 2026

- P01 isolated owner report: Vitest 4.1.12, corrected web config import, 360 SQLite API + 372 frontend + 23 PostgreSQL tests passed (755 total); application/Vercel, API tooling and browser tooling typechecks passed. The verified lock SHA-256 is `e201ee83af5e99931cc716e30da69af7624f4feea268b6ef68a1a3868b249b5f`. This is candidate evidence, not evidence of application to main or live deployment.
- P02 Prisma 7.10.1 resolution preflight passed, but both audits still returned exit 1 with three high package findings (`@prisma/config`, `effect`, `prisma`). `@prisma/config` pins Effect 3.20.0, affected by GHSA-7589-6fvf-x4pw. No supported upstream correction was verified at this checkpoint. Do not force an override or install an unreviewed upgrade; Prisma stays 6.16.2 in the current candidate. Dependency security disposition remains a release gate.
- P03 isolated application candidate: malformed session-cookie decoding returns unauthenticated instead of throwing; snapshot validation rejects missing or malformed photo media; post-commit product/review image cleanup checks retained product and review references; scheduled product-storage cleanup lists further pages without increasing the 200-deletion budget. Existing tests are retained and new cases added. These are static candidate edits; owner-run targeted checks and consolidated regression are required before main application. No historical SQL or production data changed. The reference check protects already-present references, not arbitrary concurrent external database writes.
- Outage fallback remains intentionally available: immediate unpublication from stale public browser/static caches cannot be guaranteed without a separate availability/freshness policy. Maintenance freeze still requires explicit write quiescence and retained-row verification, not the ordering toggle alone.

- P03 owner report: application/Vercel typecheck passed; 72 affected SQLite API tests and 22 affected frontend tests passed (94 targeted tests).
- P04 owner report: exact 895-path P01 + P03 candidate verified before and after checks; 363 SQLite API + 373 frontend + 23 disposable PostgreSQL tests passed (759 total), plus root utility tests, Vercel configuration validation and local workspace build (all exit 0). The utility test count was not reported. P05 application bundle preserves the exact P04 executable/configuration bytes and adds this documentation-only evidence. Application to main, local dependency synchronization and live deployment are not established by these reports. Retain the unresolved Prisma security, catalogue publication freshness, recovery coverage, maintenance freeze and release-runner gates.

### Decision history: what changed and why

| Decision | Reason and current result | Evidence / limitation |
| --- | --- | --- |
| Remove warehouse stock/reservation restrictions | Owner's reseller model superseded warehouse fulfilment. Published positive-price products can be ordered when ordering is enabled; zero-price and unpublished safeguards remain. | Existing migrations and release history below; do not resurrect old zero-stock checkout rules. |
| Remove delivery threshold/progress display | Owner removed the QAR 150/free-delivery threshold; later approved wording is Delivery available. Separate reusable progress component was exported elsewhere and removed at owner request. | Earlier discussions of team-confirmed charges do not override the latest customer copy; internal fee confirmation remains. |
| Archive paid delivered orders instead of deleting | Preserve invoice, audit and sales history while clearing the normal list. | Owner-approved change and 9j history below. |
| Phone photo hold opens details; ordinary tap opens product | Owner requested an overlay over lower cards without layout movement or an extra disclosure arrow. | Implemented before takeover; retained code/tests, current device acceptance still required. |
| Optional per-photo catalogue framing | Owner wants reversible cropping for existing/new photos, uncropped default, phone pinch/two-finger movement and desktop square handles/dragging; product-detail photos retain their separate presentation. | 9k adds metadata only. No original image deletion or invented replacements. |
| Category rail changed more than once | Older notes describe no autoplay; later approved implementation restored controlled autoplay without visible arrow/pause controls. | Exact rationale for each intermediate reversal is not recoverable from the available chat. Inspect current code/tests; do not infer requirements from older paragraphs alone. |
| Keep both local SQLite and production PostgreSQL | Existing development and hosting architecture; owner declined changing normal local environment isolation. | Compatibility must cover both generated clients and migration paths. |

For future changes append date, requirement, reason, superseded behaviour, affected files/commit and verification status. Clearly separate owner reports, inspected reports, source findings and fresh execution. Never replace missing historical reasons with speculation.

### December 13 housekeeping and retained evidence

The owner requested removal of obsolete artifacts and consolidation of useful history here. No application source, current automated test suite, historical migration SQL, asset, lockfile, environment or working database is changed by this housekeeping.

Retired manual runners (recoverable from baseline Git history; deleted with the owner's exact-list approval on December 13):
- `scripts/release1-visual.mjs`: old fixed-route native-browser visual capture utility, superseded by current e2e suites and explicit owner acceptance.
- `scripts/verify-prompt1-closure.mjs`: old native-browser interaction checks including removed rail pause controls and obsolete details geometry.
- `scripts/verify-prompt1-editor.mjs`: old standalone blog editor fixture runner. Its embedded password was explicitly labelled a disposable local fixture credential; its presence alone does not establish production credential exposure. Current blog tests/e2e sources remain; deleting this file does not purge Git history or establish credential rotation.
- `scripts/qleaves-recovery/verify-layout.mjs` and `verify-live.mjs`: one-off recovery-era live checks, including fixed 123-product/zero-stock assumptions incompatible with today's reseller catalogue. Recovery SQL, reviewed checksum, manifests and restore utilities remain intact.

Removed disposable local outputs: old `test-results` prompt/visual reports, screenshots, two release browser profiles, stale catalogue snapshots, root log files and three one-off category-edit scripts; six `apps/web/qleaves-*` diagnostic folders, web test output, compiled API/web `dist` and TypeScript build cache where present. Automatic approval review initially blocked deletion; the owner then approved all 49 exact targets. Deletion completed: 5,377 files, 1,311,851,060 bytes (1,251.08 MiB). Hash comparison confirmed all 67 protected files unchanged: tracked SQL/migration locks/dependency manifests, normal API `.env` and local Prisma database files. No application tests, builds, typechecks or browser checks were run. Removing `dist` means the owner must rebuild before using build-preview commands. Historical raw logs are not fresh release evidence. Their summaries showed: old full-web run 350 pass/1 fail followed by 351 pass; old card run 19 pass/1 fail; focused API run 73 pass; old native blog/editor report 25 explicit passes. These overlap and must never be added to the 911 baseline. Missing exit markers are not claimed successes. Screenshots were not visually re-reviewed during cleanup.

Keep installed dependencies/generated Prisma clients needed for normal work, all current tests, deployment/backup utilities, map diagnostics, maps/fonts, image provenance/licences, both migration histories and all original photo URLs. Three byte-identical photo variant pairs remain because filenames are referenced by catalogue/recovery data; deduplication is not safe merely from equal hashes. Keep private recovery exports/databases/certificates and recovery evidence; Markdown cannot replace restorable bytes.

Both old `.worktrees` are left untouched in this cleanup. The owner subsequently requested that the next agent remove them in its package: `product-experience` is clean at `79a0d00`; `qleaves-storefront` is at `4c444f9` with 20 modified/deleted tracked paths plus untracked migration/test/graph artifacts (23 porcelain entries at inspection). It contains early homepage/AR-domain experiments, not the current release. First preserve its unique diff and untracked source privately, verify that recovery copy, then remove each using Git worktree management. Do not merge it into main, delete branch history automatically, or recursively wipe the worktree directory. Keep this operation separate from application patches.

### Exact completed cleanup targets

49 targets, 5,377 files, 1,251.08 MiB removed with explicit approval. Paths below are relative to `C:/Users/HP/Desktop/qleaves`. No worktree, working database, certificate, backup, migration or current test-suite source was included.

```text
scripts/release1-visual.mjs
scripts/verify-prompt1-closure.mjs
scripts/verify-prompt1-editor.mjs
scripts/qleaves-recovery/verify-layout.mjs
scripts/qleaves-recovery/verify-live.mjs
test-results/prompt1-closure
test-results/prompt1-final
test-results/release1
test-results/release1-category-catalogue
test-results/release1-edge
test-results/release1-edge-final
apps/web/qleaves-batch-01-pagination
apps/web/qleaves-batch-01-visuals
apps/web/qleaves-batch-02-admin
apps/web/qleaves-batch-02-final-pagination
apps/web/qleaves-hover-diagnostic
apps/web/qleaves-pagination-diagnostic
apps/web/test-results
apps/api/dist
apps/web/dist
apps/web/tsconfig.tsbuildinfo
test-results/release1-vitest-output.txt
test-results/edit-category-consumers.cjs
test-results/edit-category-integration.cjs
test-results/update-category-tests.cjs
test-results/closure-api-regression.log
test-results/closure-cards-api.log
test-results/closure-cards-web.log
test-results/closure-editor-native.log
test-results/closure-final-build.log
test-results/closure-final-types.log
test-results/closure-full-web-final.log
test-results/closure-full-web.log
test-results/closure-header.log
test-results/closure-home-visual.log
test-results/closure-interactions-final.log
test-results/closure-interactions-types.log
test-results/closure-native.log
test-results/closure-rail-visual.log
test-results/closure-scroll-web.log
test-results/closure-vercel.log
test-results/closure-visual-ar.log
test-results/closure-visual-en.log
test-results/prompt1-final-build.log
test-results/prompt1-final-regression.log
test-results/prompt1-final-types.log
test-results/prompt1-final-web-build.log
test-results/reseller-prisma.log
test-results/reseller-types-initial.log
```

The copyable [handover prompt](docs/deployment/handover-prompt.txt) instructs the next chat to first provide a safe current-working-tree ZIP command, then review the uploaded source, deliver consolidated patches and leave execution of tests to the owner. It includes the separately requested removal of the two old worktrees after preservation of unique work. It is an operational handover, not another historical status log.

### Located backups (private; do not upload)

- `%USERPROFILE%/QLeaves-Private-Backups/`: December 11 pre/post C2, release and archive row exports; `qleaves-pre-c2-schema-2026-12-11-025748.dump` with SQL/listing; restored local clusters; December 13 release-preparation folders.
- Latest successful Stage 1 folder: `qleaves-release-20261213-004114-936/`, containing `PRIVATE-before.json.gz`, `prepared.json`, private logs/runtime copy and sanitized `prepare-verification.txt`. Preserve the runner receipt and artifacts together. Only the report is intended for sharing after review.
- `%USERPROFILE%/Documents/QLeavesBackups/qleaves-pre-migration-20261205-035532.json.gz`: older historical backup, not a current restore target.
- Repository-private historical inputs: root `qleaves-recovery-*.db`, recovery reports/CSV/JSON, `qleaves-production-restore/`, and `test-results/recovery/` (including pre-import compressed backups and executed SQL). Do not upload with source or replay against live production.
- No current Storage object-byte backup confirmed. Existence of older row/schema archives does not prove current full recovery coverage.

---

## Historical record (superseded where the current checkpoint differs)

## 1. Objective and scope

Finish the existing Qatar plant shop rather than rebuild it: responsive bilingual public storefront, reliable owner-managed catalogue, cart/checkout, administrator orders, invoices, delivery location, manual payment verification, durable notifications, security, recoverability and reproducible hosting. Preserve design, identity, data, and working behaviour. Current release uses the existing Vercel project and Supabase PostgreSQL/Storage. No DNS change or new production resource. Independent Render static frontend and API hosting is **Batch D, optional and not implemented or deployed in this release**; retain its staging Blueprint and documentation, server and worker entry points. Render's existing Blueprint is a combined-service staging reference, not the requested final split architecture.

The original `docs/audits/MASTER_PROMPT.md` and `docs/audits/CONTINUATION_MASTER_PROMPT.md` are preserved in the pre-cleanup ZIP and Git history; the latter's warehouse/shortage requirements are superseded. Use this section as the current business contract. Source directives are reconciled below rather than rerunning old instructions.

## 2. Authoritative business requirements

| Area | Current contract and implementation |
| --- | --- |
| Catalogue | Production is authoritative. Preserve product IDs, names, slugs, SKUs, prices, cost, descriptions, care, publication, category/space links, photo metadata and priority. Do not seed, bulk-change prices, re-import, re-enrich or restore old rows. Owner manually updated production prices and care/content; exact SQL not supplied. |
| Reseller availability | No warehouse stock, shortages, reservation or allocation. Published positive price is orderable when ordering enabled; published zero price displays Price coming soon and cannot be ordered; unpublished is private. Never invent prices, identities or availability. |
| Delivery | Customer text says Delivery available, not free delivery, QAR 150, threshold or progress. No general promise of staff contact about the charge. Internal fee confirmation remains mandatory; display product subtotal while charge is pending and actual finalized invoice amount when known. Do not mark a payment paid before fee confirmation. |
| Payment | Cash on Delivery and Account Transfer (تحويل بنكي). Keep historical `FAWRAN` enum/API/environment names to preserve records. Confirm recipient information with owner; do not assume an old phone alias is an IBAN. Reference submission is not payment verification; protect amount, paid/refund and cancellation semantics. |
| Orders | Four groups: Pending, Confirmed, Declined, Delivered. Internal `CANCELLED` maps to Declined. Preserve editable pending order, verified payment and refund safeguards, idempotency, invoice links, completed sales aggregation by product ID. |
| Homepage/shop | Owner priorities and placement ordering, not newest/random. Three category roots/eight children with direct Garden Materials exception; real category relationships, Featured independently controlled; same ordering for API/bootstrap/static/cache. Filters match descriptive care without rewriting it. |
| Content and interface | Responsive English/Arabic, two-column mobile plant grid, hover/hold product details, scroll restoration, category rail, Shop by Space, About (founded 2018), four approved Services, public blog/draft editor and private blog image access. Do not invent missing owner content. |
| Photos | Preserve 288 checked-in plant files, existing public URLs and compatibility rewrites. Admin creates/replaces up to three distinct photos with catalogue/detail variants. New uploads use signed staging/finalization Storage flow. No image migration or deletion during release. |
| Maps | Qatar PMTiles/vector fallback, local fonts, place/municipality data and map validation retained; map engine lazy-loads rather than in initial JS. Address selection and editing must preserve metadata. |
| Integrations | Resend order email, Sheets and WhatsApp; stable outbox keys, retries, lease, no unintended real provider calls in tests. Keep provider credentials server-side. |
| Reusable delivery component | Owner exported component to external repository/location; remove both copies from QLeaves including demos/tests. Preserve actual cart/order delivery logic, not just old threshold UI. |

## 3. Implementation history and evidence

| Stage | Changes and recorded evidence (historical, not a fresh run) |
| --- | --- |
| November reliability and product experience | Order idempotency, search aliases, delivery fee/Sheets confirmation, Qatar delivery map, audit/outbox, reliable retries, photo keys and care/size, static-first catalogue and admin reliability. Rate-limit persistence, request IDs, CSP reporting, signed uploads, dynamic sitemap. |
| 2026-12-05/06 Release 1 | Category hierarchy, bilingual content, Shop by Space, blog/editor, About/Services, responsive grids and rail, address confirmation, equal manual payment choices, delivery threshold removed from customer UI. Original Release 1 report: 331 web, 308 SQLite API, 13 PostgreSQL tests; visual EN/AR at 390/768/1440. Historical 124-product/280-media fixture is not current production. |
| 2026-12-07 recovery | Protected SQLite source had 123 products/278 media; recovered and reconciled 69 owner records (192 total), including uncertain identity flags, not invented product data. Recovery SQL has nonempty-target guard and reviewed checksum; original import completed. Old recovery files are not a current data source. Historical `scripts/qleaves-recovery/` retained for provenance and isolated restoration tests. Never replay into live nonempty catalogue. |
| 2026-12-08 Prompt 1 closure | Hover/hold details, scroll restoration, rail, responsive About/Services, header focus and photo/editor improvements. Older 351 web, focused API and native CDP evidence recorded; physical Safari and live production not established by that run. |
| 01A–01D-S | Removed runtime stock restrictions across tests, importer and API; isolated PostgreSQL history/upgrade tests, Playwright corrections and tool typechecks. Retired demo-draft publisher and move-database script. Both schemas/migration histories retained. |
| A customer requirements | Owner priority ordering, checkout delivery/transfer wording, light filtering, order tab and UI consistency. Full 355 web/328 SQLite/17 PG, build/typechecks; initial browser failures corrected in targeted rerun, including rails and map fallback. Production backup exact restore corrected time-zone fingerprint handling. |
| B local copy/admin/cleanup | Private persistent copy of production backup; migrate only local cluster, verify all retained data, stop. Isolated preview resets local copied passwords/sessions and disables external providers, bound to loopback. Admin order groups, repository path checks, lazy map bundle guard. Final B log 359 web/334 SQLite/17 PG/117 browser/2 repo tests; two browser replacement failures, 12 intentional skips. |
| C1 final corrections | Photo editor locks before asynchronous fingerprint and tests wait for successful real mutation response; both first-photo and replacement on phone/desktop passed. Transactional product and store-settings audit entries. Strict fresh catalogue generation for Vercel. Read-only release-boundary checker verifies migration checksum prefix, legacy/new structure, statuses, counts. 63 focused API, 26 focused web, 17 PG, 4 browser passed. Later full 360 web/62 files and build passed after ws update. |
| C2 operational security | Data API previously enabled with 20 tables readable/writable by anon/authenticated and no RLS. Owner disabled it, exported verified data and schema archives and downloaded Storage files. Guarded manual SQL enabled RLS/revoked grants on 20 tables; owner verified both roles 20/20 protected, 0 accessible. Local rehearsal restored 906 original rows, hardening changed no application rows, migrated to 18 secured tables with all retained data matching. |
| C2 final cleanup (this patch) | Consolidates history, removes old audit/status/planning documents and owner-exported progress component, retires stale baseline command, strengthens privacy, migration checksum/role access and verified TLS checks; adds guarded admin password/session rotation and hash recheck before login session issuance. No new schema migration. Exact-current-tree regression still required. |

### Original prompt cross-reference

- Original 0–1, 11, 13–15 / continuation 0–2, 17–18: preserve existing architecture, audit, truthful verification, documentation and controlled release. This record consolidates those requirements; historical evidence remains in previous source snapshots.
- Original 2, 9–10 / continuation 9–10, 14: Qatar connectivity, static-first performance, mobile/Arabic, lazy maps, error/fallback handling. Tests and bundle gate implemented; physical-device/Qatar network verification still required.
- Original 3–4 / continuation 5, 5.5: manual payment, WhatsApp. Current Account Transfer labels and finalized amount safeguards supersede earlier Fawran wording; real receiving details and integrations need approval.
- Original 6.1–6.7 / continuation 8–10, 14: storefront, categories, search, cart, address, maps and owner sorting. Preserve existing visual and business behaviours.
- Original 6.8–6.10 / continuation 3–4, 6–8, 11, 15: admin, inventory, orders, invoices, product/photo management. Remove old warehouse/shortage flow entirely; retain financial integrity, audit, four groups and delivery confirmation.
- Original 7–8 / continuation 12–13: provider reliability, security, privacy, auth, backups and incident containment. Keep server-only keys and outbox. Real providers, historic access evidence and remaining advisories require operator review.
- Original 5, 12 / continuation 16–17: retain Supabase, deploy existing Vercel release, separate optional Render architecture later. No new automatic deployment or migration in this patch.

### Latest recorded regression, before this cleanup

Combined distinct suite counts from earlier owner logs: 360 frontend, 336 SQLite API, 17 PostgreSQL, 119 browser, 2 repository audit = 834 passing recorded checks. Not one full-suite run at this exact tree; targeted retests overlap earlier runs. Twelve browser skips were intentional. All five TypeScript areas and build previously passed. Existing large deferred map chunk and React `act` warning were nonfatal. Deleting two obsolete progress-component test files changes the frontend test count; new PG rotation and release-check tests add coverage. Do not use 834 as a new release total. Run the combined verification below.

## 4. Actual production evidence and migration inventory

Owner-reported latest database export `qleaves-pre-c2-2026-12-11-024659.json.gz` (2026-12-10 21:17:13 UTC) restored exactly: 20 tables, 906 rows. SHA-256 `9DADA51ECB8792C04BF4E7376A0A52A7F85894935BBFBFCE53B891A12790885C`. Prior backup also passed. PostgreSQL 17.11, SQL Editor role postgres, owner of all 20 public application tables. Vercel connections confirmed correct by owner; check actual runtime/session role using read-only connection privately. Schema backup archive `qleaves-pre-c2-schema-2026-12-11-025748.dump` (412734 bytes), manifest (53687), readable SQL (353074) created/inspected, not independently restored to Supabase. Keep a post-hardening schema backup too. Storage: one public product bucket, one private blog bucket; 10 product objects and 1 blog object, downloads confirmed but count/paths/hashes not independently checked. 278 static media records for 123 products, 10 Storage media records for 5 products; 288 plant files remain in Git. The media counts do not establish every product has an image. No deletion based solely on reference scans.

Production counts in that export: Product 192; ProductMedia 288; Category 11; ProductCategory 190; ProductSpace 1; BlogArticle 1; BlogImage 1; Review 1; AdminUser 1; StoreSettings 1; Session 4; RateLimitBucket 3; AdminAuditLog 0; NotificationOutbox 0; Order/OrderItem/OrderDeliveryLocation 0; Inventory 192; InventoryMovement 2; migration rows 18. Operational counts can change. Preserve every retained field; compare against the final snapshot, not this table alone.

| PostgreSQL migration | State at last read-only production inspection |
| --- | --- |
| 0_init; 1_order_idempotency_key; 2_product_details; 3_search_aliases | Applied |
| 4_delivery_confirmation_sheet_sync; 5_order_delivery_location; 6_audit_log_notification_outbox; 7_order_fingerprint_outbox_lease | Applied |
| 8_product_media_photo_key; 9_product_care_details; 9a_product_size_details; 9b_admin_list_indexes; 9c_unset_demo_prices | Applied |
| 9d_manual_fawran; 9e_reseller_inventory; 9f_remove_payment_link; 9g_release1_content_discovery; 9h_category_hierarchy | Applied |
| **9i_remove_reseller_inventory** | **Only pending; apply once with approved release** |

Exact historical PostgreSQL and SQLite migration files are immutable. The final SQL runs in a transaction, drops Inventory/InventoryMovement and reservedQuantity/fulfilledQuantity on OrderItem, replaces OrderStatus and maps PREPARING/OUT_FOR_DELIVERY to CONFIRMED. Other order data remains. No re-seeding, no bulk product update. 17 application models plus `_prisma_migrations` remain. If no other changes, 906 - 192 - 2 + 1 = 713 rows after migration; legitimate session/rate-limit/audit changes alter that total. Existing product prices, names, descriptions, care, media and IDs must remain exact. No new migration required for wording, audit events, owner priority, cleanup, TLS or manual security grants. Prisma `migrate deploy` does not detect all schema drift, so run the separate comparison. SQLite migrations are for local/test only.

## 5. Security, recovery and operational status

- Data API disabled (reported by owner). Keep it disabled; Storage/Auth and direct Prisma PostgreSQL are separate. Public app tables previously accessible through Data API: potential exposure, not proof of exploitation. Preserve available historical gateway/PostgREST/database logs and audit changes; inform owner and assess incident/reporting obligations if evidence warrants. Do not put logs/customer data/secrets in Git. Rotate existing admin password and revoke sessions using guarded utility below, after deploying the corrected auth flow; review other credentials if evidence indicates compromise.
- Manual security SQL: `docs/deployment/sql/c2-inspect-access.sql` (read only), `c2-harden-app-tables.sql` (explicit transaction). Owner verified 20 RLS-enabled tables and zero accessible to anon/authenticated; after migration expect 18/18/0. Script preserves table owner and service_role access, Supabase Storage/Auth, data and historical migrations; restricts postgres schema-local default grants. It does not revoke managed supabase_admin defaults, global grants, service-role privileges, or grant least-privilege runtime role. Keep Data API disabled and automatic future table exposure off if available; rerun role checks after future migrations. Do not force RLS on owner-operated tables without designing policies. Review routines/views/other exposed schemas and Storage separately. No public database API used in current code; backend uses Prisma/pg, images use Storage HTTP endpoints.
- Production Vercel gate now checks migration checksums, rejects incomplete/duplicate/unknown migrations, verifies RLS/effective anonymous/authenticated permissions on recognized Supabase hosts, and enforces verified TLS. Runtime pg and backup/inspection connections also verify remote TLS; URL TLS settings must not override verification. Set server-only `QLEAVES_DATABASE_CA` to the actual contents of the downloaded Supabase PEM certificate in Vercel Production (and any relevant preview/staging). Do not use a Windows path in Vercel or put the certificate into Git. Node default trusted roots used if no additional CA; fail closed on trust problems. Prisma CLI uses its own `sslmode=require&sslaccept=strict&sslcert=<absolute CA path>` or equivalent verified configuration; the Node CA variable alone does not configure Prisma's Rust engine. Never bypass certificate verification. Supabase SSL Enforcement (both legs of pooler) is a separate project setting; verify in dashboard and schedule compatible change if needed.
- Dependency audit last owner report: ws 8.21.3 -> 8.23.2 fixed; 7 findings remain (2 critical, 4 high, 1 moderate; production chain 4 high). Locked Prisma/client/config 6.16.2, deepmerge-ts 7.1.5, effect 3.16.12; Vitest/mocker 3.2.7, tinypool 1.1.1. Prisma CLI/config dependencies principally tooling, but client peer appears in production audit; not proof of harmlessness. Vitest/Tinypool development-only still threaten trusted machine/CI. Do not expose test servers or run untrusted code with live credentials. Advisories: GHSA-ggr8-5vv4-36mx, GHSA-38f7-945m-qr2g, GHSA-7589-6fvf-x4pw, GHSA-82fw-gwwq-j7x9, GHSA-qxg6-89mg-rqv8, GHSA-5gmw-xhrv-c9v3, GHSA-85c8-ppgw-ccpr. Review current `npm audit --omit=dev`, `npm audit`, `npm explain`, and `npm audit fix --dry-run --ignore-scripts`; do not force major upgrades or hand-edit lock integrity. Owner must accept residual risk temporarily or apply verified compatible fixes. No blanket waiver or zero-vulnerability claim.
- Verify privacy-safe diagnostics, CSP report-only and no production secret in browser bundle. Review legitimate CSP reports before separate enforcement (not automatically promoted here). Keep RATE_LIMIT_SALT stable (used by existing invoice links and persistent rate limiting); rotating admin password intentionally invalidates sessions but not public invoice signing keys. No secret or private values in release logs.
- Owner declined Vercel Authentication/maintenance protection because no real customers expected. That is not a technical write freeze. Old build may break after inventory removal. Stop admin edits, checkout/testing, signed uploads, queued/in-flight work and cron/other DB clients around cutover; check for new orders before migration. Scheduled Vercel worker 03:00 UTC; check Supabase pg_cron/other automation too. A verified freeze is strongly preferred; if owner proceeds without protection, explicitly accept residual downtime/concurrent-write/recovery risk and stop on unexplained differences. Do not restore an old backup over new writes. Old Vercel deployment rollback alone cannot restore removed tables. Restore drill was local, not an in-place hosted rollback; agree a recovery/forward-fix procedure before mutation.

## 6. Local verification (one combined log)

Use Node 24 and locked npm install. Stop local preview; use isolated PostgreSQL and SQLite tests; ensure production URLs/provider secrets are absent from test process. Never run `npm run setup` against production. The scripts below are ordered; stop on first nonzero exit. Browser dependencies need the installed Playwright browser. `npm ci` from a trusted checkout when dependencies need refresh. Run from repository root:

```powershell
$log = "$env:USERPROFILE\Desktop\qleaves-c2-final-verification.txt"
$steps = @(
  'node --test scripts/audit-repository.test.mjs scripts/release-checks.test.mjs',
  'node scripts/audit-repository.mjs',
  'npm run prisma:generate -w @qleaves/api',
  'npm run supabase:validate',
  'npm run typecheck',
  'npm run typecheck:tools -w @qleaves/api',
  'npm run typecheck:e2e -w @qleaves/web',
  'npm test',
  'npm run test:pg -w @qleaves/api',
  'npm run build',
  'npm run verify:vercel-config',
  'npm run test:e2e -w @qleaves/web',
  'git diff --check'
)
Set-Content $log "QLeaves exact-tree verification"
foreach ($step in $steps) {
  "`n>>> $step" | Tee-Object -FilePath $log -Append
  cmd.exe /d /c $step 2>&1 | Tee-Object -FilePath $log -Append
  $code = $LASTEXITCODE
  "EXIT: $code" | Tee-Object -FilePath $log -Append
  if ($code -ne 0) { throw "Verification failed: $step" }
}
```

Tests are intentionally not a live order, payment, email, Sheet or Storage acceptance. Use `docs/deployment/local-production-copy.md` for persistent copy and preview. Do not add private logs to Git. `node scripts/audit-repository.mjs` is a filename audit, not a content or history secret scan.

## 7. Final Vercel release runbook (manual, owner-controlled)

1. Complete local verification. Confirm exact source commit/branch/main remote, no secrets in staged diff/history, actual existing Vercel production SHA, owner approval, real receiving details, residual security risks and recovery plan. Keep previous production backup and Storage bytes with original bucket/object paths. Set `QLEAVES_DATABASE_CA` in Vercel from official project CA; verify strict TLS runtime/build connection before relying on new code. Do not trigger premature release. Avoid admin edits and workers during cutover. Confirm actual project ref (pooler hostname alone is not project identity) and user from actual production URLs. Keep Data API OFF.
2. From `apps/api`, in a separate trusted PowerShell, set `NODE_EXTRA_CA_CERTS` to downloaded CA file, and prompt for session pooler URL on 5432 using `Read-Host -AsSecureString`; put it into `RELEASE_DATABASE_URL` and `BACKUP_DATABASE_URL` only for this operation. Never put URL/password on command line. Run `npx --no-install tsx scripts/inspect-release.ts pre`. Expect 18 applied/only 9i pending. Also run `npm run supabase:check` from root using certificate-verified `DIRECT_URL` and `DATABASE_URL` (both may be session URL for CLI). Exit 2 is expected structural diff before migration; compare generated SQL with 9i, never execute it. Exit 1 is failure. Check extra indexes/constraints/routines/privileges through saved schema archive; Prisma diff doesn't inspect everything.
3. Immediately before migration export a fresh private `before.json.gz` with `npx --no-install tsx scripts/backup.ts export <path>`; drill it (`backup.ts drill <path>`), optionally local-copy for isolated upgraded preview; verify exact data. Save fresh post-hardening schema/ACL archive and manifest via PostgreSQL 17 pg_dump (`--schema-only --format=custom`, `pg_restore --list`, `pg_restore --file=...`), with verify-full/CA; separate Storage object backup and checksums. Do not log secret connection strings. If counts or changes are unexpected, stop. Keep recovery point in private folder, not repo. Check order count and no active writers again before migration.
4. From root, set both production CLI URL variables to confirmed direct/session pooler with strict CA options and `QLEAVES_DATABASE_PROVIDER=postgresql`. `npm run supabase:status` should identify only 9i (pending status may exit nonzero). With explicit approval, `npm run supabase:deploy`. Then `npm run supabase:status` must be up to date; `npm run supabase:check` must return 0/no structural differences. `inspect-release.ts post` must confirm 19 migrations. Do not use `migrate dev`, `migrate reset`, `db push`, seed/catalogue/enrichment, old recovery script, or historical baseline. No automatic production writes by build.
5. Before orders/edits, export second snapshot with `backup.ts export <after>`; run `npx --no-install tsx scripts/inspect-release.ts compare <before> <after>`. Both must be from the same verified project. Strict equality for all retained records except explicit 9i transformations and new migration row; operational changes without freeze cause comparison failures and require investigation. Run `c2-inspect-access.sql` and verify all 18 application tables protected, anon/authenticated no effective table/column grants. Verify `Product`/`ProductMedia`/category links and all retained data, no invalid constraints. Do not rerun destructive SQL or blindly restore on mismatch.
6. Clear shell credentials. Commit reviewed exact cumulative code (including untracked source and lock) locally, then push to existing main only when ready to trigger Vercel. Successful build must show environment validation, all 19 migration checksums, access check, fresh public catalogue/bootstrap, typechecks and build. No stale snapshot fallback on production release. Verify deployed commit and readiness. If failure, protect writes, investigate forward fix/recovery with owner; Vercel rollback alone does not restore legacy schema.
7. Live acceptance: `qleaves.qa`, www canonical redirect, `/api/v1/health`, `/api/v1/ready`, `/api/v1/catalogue`, `/sitemap.xml`, direct product/category/invoice links, images and generated public catalogue; verify data and owner priority, English/Arabic, phone/desktop, no threshold or old customer payment labels, zero-price/unpublished rules, map and address, cart/checkout. Verify four groups, product admin, actual signed Storage first-photo/replacement on approved test product, approved COD and manual transfer test order, fee/payment/invoice transitions, Resend/Sheet/WhatsApp using safe approved recipients. Avoid creating real orders or messages without approval. Physical Safari and Qatar network latency remain actual-device/network acceptance. Do not claim successful production integration from mocks. Review logs, restore scheduled workers/normal access once verified.
8. Rotate admin password (next section) and confirm old session rejected/new login works. This intentionally changes auth/audit rows; perform after before/after migration comparison. Keep incident evidence and review remaining keys. If needed rotate other credentials deliberately, not indiscriminately. Render remains a separate client-approved project after Vercel is stable.

### Guarded administrator rotation (after successful deployment and verification)

In `apps/api`, with operator approval and no concurrent admin activity, keep `RELEASE_DATABASE_URL` (base session/direct URL, no insecure SSL params), `NODE_EXTRA_CA_CERTS` or `QLEAVES_DATABASE_CA` set privately. Set `QLEAVES_RELEASE_PROJECT_REF` to verified 20-character project reference; if multiple admins, set `QLEAVES_ADMIN_EMAIL` privately to the exact account. Set `QLEAVES_ROTATION_PASSWORD` from a concealed secure prompt (16–200 characters, unique; no surrounding whitespace). Run `npx --no-install tsx scripts/rotate-admin-password.ts --approved-rotate-existing-admin`. It requires exactly one existing selected account, hashes with Argon2, transactionally changes password, deletes only that account's sessions, adds a non-secret audit event; never seeds or imports. Clear variables/password from shell and do not share. In-flight requests that already authenticated may finish; avoid admin requests during rotation. If failure or connection loss, verify actual new login/session state before retry. Old Vercel builds can race password rotation; deploy corrected auth first. If historic exposure warrants immediate rotation on old build, temporarily block admin/login and drain requests first.

## 8. Retained files and cleanup decisions

- `apps/api/prisma` (both schemas, all migrations, catalog input and updates), `scripts/qleaves-recovery` (historical SQL byte checksum, manifest, owner input and tested recovery utilities), `apps/web/public` static files, map data/fonts, catalogue photo manifest/credits and photo coverage evidence remain. Historical SQL is not a current import instruction. Do not delete old product image files merely because 10 original variants are no longer directly referenced.
- Keep `api/index.ts`, `vercel.json`, `render.yaml`, `scripts/run-render-cron.mjs`, backend server/SPA support, staging environment and all runtime dependencies. Keep current tests, map assets, catalogue scripts, local copy/preview, outbox, photo upload, security SQL, licensing. Keep operational technical guides distinct from history. No dependency removed only on grep evidence.
- Removed historical Markdown reports and prompts under `docs/audits/`, recovery/reseller ledger docs and earlier status/changelog/current requirements/C1/C2/operator/stage-9/hardening reports after consolidation. Original tracked versions remain in Git history, full original set in the owner-provided ZIP; preserve that ZIP privately. Technical image-source credits, manifests, and photo coverage data remain. Obsolete root one-off CSV exporter is retired (hardcoded old SQLite path and Inventory). Existing private recovery exports and backups are not removed.
- Removed both owner-exported delivery progress component copies (`apps/web/src/reusable/threshold-progress`, `reusable-assets/threshold-progress`), including original archived source and its tests. No import from the remaining active app was found; no active cart logic removed. Stale worktree entries removed from local launch configuration. Actual worktrees/generated clients/logs are ignored local files, not tracked patch content; do not blindly delete `.worktrees` because they may contain uncommitted work. Use `git worktree list` and inspect each worktree/branch before any removal. Generated Prisma clients are recreated by `npm run prisma:generate`; test reports/cache/build output can be regenerated. Do not use `git clean -fdx` or delete `.env`, backups or databases.

Technical references: [Vercel/Supabase](docs/deployment/vercel-supabase.md), [local production copy](docs/deployment/local-production-copy.md), [product image Storage](docs/deployment/product-image-storage.md), [outbox worker](docs/deployment/outbox-worker.md), [Render staging](docs/deployment/RENDER_DEPLOYMENT.md), [maps](docs/maps/README.md), [catalogue photo evidence](docs/catalogue/photo-report.md). Maintain this single project record with future verified results; do not create a new status file for each patch. All provider actions, risk decisions and final live acceptance are operator gates, not completed by this patch.

## 9. Post-release UI acceptance refinements (2026-12-11)

Owner confirmed the business-settings save fix works. Production migration `9i_remove_reseller_inventory` was already applied; the before/after backups recorded 906 to 713 rows and the retained data comparison passed. This frontend-only follow-up responds to the owner's eight desktop/iPhone screenshots: office enquiry brand composition and WhatsApp spacing, mutually exclusive mobile category expansion with independent category links, compact product cards with optional photo accessibility and grouped care/advanced/organisation controls, a structured admin blog library/editor, and complete sales metric rows. English/Arabic and the existing design tokens, routes, prices, publication, photo upload, content workflows, financial calculations and backend contracts are retained. No new migration, dependency, provider configuration, asset or Render change. Test coverage is extended for the UI changes; run targeted frontend tests, frontend typecheck/build and `responsive-redesign.spec.ts` in the existing isolated Playwright environment before deploying. Physical iPhone Safari and the real deployed site still require owner acceptance.

Form contrast follow-up: native select/option surfaces now share explicit light storefront and dark admin palettes, including native color schemes, placeholders, disabled fields, focus and file-picker buttons. Autofill receives a matched paint layer; forced-colour users retain system colours. The owner's redesign verification showed two typechecks passed and 342/344 frontend tests passed; the business-settings mock incorrectly expected no TanStack mutation context, and a catalogue wait expired during loading. Corrections keep exact payload and cart assertions. The new computed-style browser checks require local execution; actual OS-native menus still need physical Safari/desktop acceptance. No migration or provider change.

### Post-release workflow simplification
- Category rail is user-controlled and swipeable without autoplay, cloned items or playback controls; owner ordering remains internal and the shelf is called Discover our plants. SVG arrows replace text glyphs in Services and Blog.
- Mobile category disclosures slide in and out, mutually exclusive and reduced-motion aware. Admin product cards hide secondary controls behind one chevron. Sales summary shows delivered orders and total/paid/unpaid, retaining daily financial breakdown.
- Confirmed orders offer Back to Pending and Mark delivered. Both payment methods share the payment toggle with existing final-charge and closed-order guards. Declined paid orders can be restored only with explicit confirmation that funds are still held; retain verification, clear refund follow-up transactionally, audit the change. Paid/financially protected orders remain non-deletable.
- Checkout shows a fixed Qatar prefix, validates eight national digits for new orders, preserves historical idempotent replays, and makes the map the main delivery step with optional manual address details. No migration or infrastructure change. Runtime and physical-device acceptance must be verified.

## 2026-12-11 — Catalogue, invoice and services ergonomics

- Reuse the Google Sheet sync panel in Dashboard and Invoices; refresh order queries after sync. Delivered and Declined cards expose individual delete controls for eligible orders. Paid or accounting-linked orders remain protected: hard deletion would remove database invoice/sales history even if a Sheet row remains. Owner decision pending on a non-destructive archive workflow.
- Order location summaries show municipality and area, with detailed address and provenance behind a disclosure; copy and map actions stay available.
- Product name and category can be edited directly; price stays visible and height is in basic details. New-product creation generates absent slug/SKU server-side, defaults photo alt text to the name, and normalizes first-letter capitalization. Existing IDs and links are stable. Optional operator-only SQL files in `docs/deployment/sql/` preview and apply first-letter normalization to existing products; never run as a migration or seed.
- Shop hides redundant Where picker, keeps existing deep links, uses stable light buckets and a compact native sort icon. Care prose is unchanged. Product photos fit rather than crop. Services uses four supplied square WebP photos, without the unrelated placeholder, while keeping approved services and enquiry content.
- Runtime tests and physical-device acceptance must pass before pushing. No new Prisma migration or dependency change. Render deferred.


## Paid delivered order archive — release addendum

The owner approved archiving instead of deleting paid delivered orders. `9j_archive_delivered_orders` (SQLite counterpart `20261211120000_archive_delivered_orders`) adds a nullable `archivedAt` and a list index only. Existing orders start visible; neither migration removes or rewrites financial data. The normal Delivered list and counts exclude archived orders; its View archive control provides a searchable, paged list and Unarchive returns an order to Delivered without changing payment or status. The action is admin-authenticated and transactionally audited, and may only be applied to paid delivered orders with no refund follow-up and final delivery charges. No automatic archival, deletion, refund, email or new Sheets row is triggered. Invoices, public signed links, Sales, manual Sheets synchronization and pending notification jobs remain unaffected.

**Historical archive release checkpoint (December 11; superseded by the final stabilization note below):** run both Prisma client generations, schema validation, typechecks, SQLite/PostgreSQL and frontend/browser regression locally. Before release, use the known QLeaves Session Pooler connection and trusted certificate, back up and drill the current production database, and retain a schema archive. `inspect-release.ts pre` expects exactly 19 applied and only 9j pending; `supabase:check` should show only the new nullable column and index. After `npm run supabase:deploy`, `inspect-release.ts post` expects 20 applied, no pending and the 18 protected tables, and `supabase:check` must match. Export the after snapshot before editing or archiving and compare via `inspect-release.ts compare <before> <after>`; only the new null archive column and migration history may differ. Verify permissions remain 18/18 RLS with zero anon/authenticated access. Push only after verification. The additive migration is compatible with the previous application while it is being deployed. If rollback of application code is required, leave the nullable column/index in place rather than deleting financial data; older application versions do not hide archives. Do not seed, reset, reimport or change the Supabase Data API. Keep prior 9i backup comparisons and historical rehearsal available using `pre-inventory` and the reviewed upgrade path.


## 2026-12-11 — Accepted archive release and final staged improvements

Owner reports archive migration 9j applied, 57 capitalization corrections and zero remaining lowercase names, pushed main, and all 20 live acceptance items passed. Prior combined automated verification: 804 passing (two browser skips). Production backup comparison for 9j was not supplied in chat; retain and verify it. This follow-up needs no new migration or production data rewrite.

- Homepage rail uses the nine existing leaf categories, preserves owner order and real URLs, no cloned cards or visible pause/arrow controls. Autoplay stops on interaction, reduced motion, offscreen or hidden document. Continuous movement without a dedicated pause/stop mechanism is a WCAG trade-off; no blanket accessibility-conformance claim. Four existing photos reused for distinct relevant tiles, with 480px versions; five licensed candidates require local preparation and visual review before build. See image credits. Build fails if any required image file is missing.
- Cards request only catalogue-size variants (640px maximum edge for current paired uploads) and keep larger detail variants for detail pages. Next slide warmed 800ms before transition, only visible cards; no all-photos preload, respect reduced motion and save-data/2G where supported. Legacy media unchanged. 480px pilot on 142 bundled 640px photos reduced estimated WebP bytes from 4,052,698 to 2,607,152 (35.7%, quality 82); not live CDN measurement. No extra product Storage variant or destructive reprocessing until real device quality, schema/upload/cleanup and byte benefits are verified.
- Unarchived delivered orders may be moved to Pending or corrected paid/unpaid. Reopening retains payment and invoice identity, excludes sale from delivered reports; Sheet reconciliation removes the old completed sale, restores one row when eligible again. No automatic refund or physical transfer. Prior payment audit remains and protects deletion even after marking unpaid. Archived orders require explicit unarchive. All cooperating Sheets mutations use local exclusion and PostgreSQL transaction advisory lock on separate connection; contention retries; a live concurrent Google integration test and connection-budget check remain release gates. No guarantee against manual Sheet edits or uncertain external timeout delivery.
- Render staging blueprint is prepared with manual deploys, separate Supabase project/Storage/Sheet, exact staging host validation, migration/RLS gate and readiness checks. Keep production on Vercel until explicit approval and isolated staging acceptance. No provisioned Render service or DNS changes claimed. Production dependency advisory disposition and admin rotation remain unresolved unless owner supplies verification. Full runtime, browser and platform tests pending.


## Final stabilization — revised migration boundary

The repository contains 21 PostgreSQL migrations. Verify the actual database history and checksum prefix read-only; do not infer live state from earlier reports. The current release inspector checks `pre-inventory` (9i, 9j, 9k pending), `pre` (9j, 9k pending), `pre-framing` (only 9k pending) and `post` (21 applied, no pending). The 9k migration adds only nullable `ProductMedia.catalogueCrop`; existing values must remain identical and the new field starts null. Before any approved production migration, verify the exact pending set, backup and restore drill, RLS and permissions, and schema diff. Compare before/after snapshots while writes are frozen. Keep the old code and data backup; do not reset, seed or reimport. Local SQLite reconciliation must never be used to replace live PostgreSQL data. Production preview, live configuration and acceptance gates remain pending until separately verified.


## P06 — catalogue continuity and Storage preservation

Owner priority: immediate cached browsing, silent background refresh and no manual retry when usable data exists. Start catalogue network requests independently of IndexedDB; retain a newer in-memory copy on failed or older refresh; revalidate active product queries, with automatic detail recovery. Keep a neutral checkout confirmation note during fallback; retain truthful no-data errors and authoritative 404 handling. CDN catalogue stale-while-revalidate shortened to 120 seconds after 60 seconds fresh. Existing server-side price and publication checks remain authoritative. Scheduled Storage deletion paused until the owner completes photo uploads and verifies a new private Storage backup; ordinary explicit photo edits remain unchanged. No production change, migration, or backup is implied by this source candidate. Prisma security and production recovery/freeze gates remain open; P06 verification pending.


## Advanced cropper candidate — December 13 (isolated, unverified)

Branch `codex/advanced-photo-framing` at `C:/Users/HP/.codex/worktrees/advanced-photo-framing/qleaves` first copied all 32 dirty/untracked paths from main, including prior cleanup and security/catalogue changes. Main was not edited. Added official `react-advanced-cropper` 0.20.1 (React peer >=16.8.0), lazy editor and CSS, exact license notice in public third-party-notices.txt; removed custom pointer/gesture/handle implementation and old editor-only CSS. Existing normalized catalogueCrop validation, persistence, conflict protection and storefront rendering are retained for data compatibility. No migration, image upload or cropped canvas output is introduced. Vite shared vendor grouping excludes both cropper packages so the dynamic import can remain separate. Bundle sizes and browser behaviour are not measured; tests/typechecks/builds were not run at owner request. Dependency installation used ignore-scripts and system trusted CAs, without disabling TLS. Security audit remains pending.

Known limitation requiring resolution before acceptance: existing upload creates 640/1400 variants and does not preserve original-resolution uploaded bytes. This candidate leaves that pipeline intact; it does not satisfy full-resolution archival. Do not claim otherwise. Physical touch/resize/reopen/save/reset/CORS behaviour and React 19 compatibility still need owner verification. Original framing metadata/schema helpers remain deliberately: deleting those would lose compatibility. Unit test uses a UI mock for submission, not gesture certification. Do not merge or deploy before owner results.


### Framing verification follow-up — December 13

Owner explicitly authorized this agent to run tests/builds for framing, and confirmed: preserve the existing upload pipeline; full-resolution source storage is outside this change. The previous original-resolution limitation is therefore resolved by scope clarification, not by adding new files/Storage objects.

The initial owner generation failure was setup-related: the workspace-scoped ignore-scripts install lacked API dependencies/Prisma engine binaries. Installed both workspaces in the isolated checkout and rebuilt official Prisma engines using system trusted CAs (TLS verification kept enabled). Both clients generated. Application/API/web/Vercel typechecks and the production build passed. Focused frontend: 36 tests; API geometry/photo persistence: 20 tests passed. First real-browser save/reset workflow passed phone and desktop (2 tests). Expanded gesture/reopen/resize/cancel result is recorded below after completion. Browser tooling typecheck passed. No normal environment file, production database or main source changes were made.

Build evidence: dynamic AdvancedPhotoFramingEditor JS 88.82 kB / 24.72 kB gzip; CSS 10.14 kB / 1.61 kB gzip. Cropper code is deferred behind the admin editor import, with both cropper packages excluded from the shared vendor chunk. Existing large deferred map chunk warning remains. npm audit returned 4 high findings, all existing Prisma/config/deepmerge-ts/effect chain; no cropper advisory in that audit. This is dated audit evidence, not a guarantee of future security. No automatic major dependency upgrade performed.

All custom pointer, pinch, corner-projection and keyboard gesture calculations were removed from PhotoFramingEditor, together with old viewport/selection/handle styles. The remaining shared normalized-coordinate parser, renderer and bounded adapter are intentional compatibility/persistence functions used by storefront/API/new uploads, not a second gesture editor. Existing migration 9k remains immutable. Public third-party-notices.txt preserves the complete published React Advanced Cropper MIT license verbatim. No upstream demonstration assets copied.


Final framing verification: application/API/web/Vercel typechecks, e2e tooling typecheck, full API+web build, 36 focused frontend tests, 20 API geometry/persistence tests and expanded phone/desktop browser workflows passed (2 browser tests, final run 42.8s). Browser workflows exercise synthetic pinch (phone), mouse image drag (desktop), save, unchanged media URLs, reopen, browser resize without metadata mutation, cancellation and reset. Initial expanded runs caught a test-selector/syntax issue and a real desktop interaction configuration issue; all were corrected before the final pass. Cropper now uses a non-movable stencil with resize handles, letting image drags reach the library image-transform handler. Explicit move/resize callbacks and unrounded coordinates keep metadata precise; stable geometry settings avoid reference churn. No disabled/skipped tests introduced. These checks cover isolated Chromium fixtures, not physical iPhone Safari, production Supabase images/CORS or every unusual real-world source image. Final browser server build succeeded after the last implementation change.

Dependency lock comparison against dirty main: zero existing package version changes or removals; only advanced-cropper, classnames and react-advanced-cropper package paths added. Prior uncommitted source paths match main except deliberate integration updates to the project record, web manifest, lockfile and Vite chunk grouping. All historical SQL contents match; ten pre-existing main CRLF vs worktree LF checkout differences are line-ending-only under .gitattributes, not migration edits. No production migration, main merge, commit, push or deployment performed. Next step is owner review of the isolated branch and physical-device acceptance, then deliberate integration with the current main changes.


### Main integration — December 13

Owner authorized applying the verified framing changes to the main local checkout and pushing GitHub main. Fetch discovered origin/main already at 0fc8483 (verified P01/P03/P06 release candidate), while local HEAD remained at 28711e6 with exactly the same tracked working contents as origin/main. Verified that equality before advancing local HEAD/index to 0fc8483 without changing working files; untracked handover document preserved. Applied only the ten framing implementation/dependency/test/license/record paths. Final expanded browser workflow passed both phone and desktop with additional no-horizontal-overflow, button containment/non-overlap and cropper/preview separation assertions. These are Chromium layout/interaction checks, not perfect alignment certification for every screen or physical Safari. No production database migration or independent deployment verification is implied by the Git push.


## Full-photo fit and touch controls — December 13

Owner requested preserving the whole photograph inside square cards, with white side margins for portrait images (top/bottom for landscape), natural zoom-out to full fit, hidden phone zoom buttons and retained desktop controls. Metadata now permits a bounded square viewport beyond the image edges. The inferred source aspect ratio and actual image dimensions constrain padding and zoom; invalid crop submissions remain rejected. Existing in-image saved crops and null/reset remain compatible. No schema migration, image rewriting, new Storage object or upload-pipeline change. Shared renderer displays the margins; the photo crossfade surface is white. Advanced Cropper defaults to full-fit coordinates and uses explicit padded bounds with imageRestriction.none, since the library's image-bound defaults otherwise clamp the square inside portrait sources. Geometry remains owned by the library; no custom pointer handling added.

Verification: 22 API geometry/persistence tests and 36 focused frontend tests passed; final real-browser phone/desktop workflows passed using an existing 480x640 portrait asset. They verify pinch/drag, pinch-out or desktop Zoom out to a 75%-width full portrait within the square, hidden phone buttons, layout containment/non-overlap, save/reopen/resize/cancel/reset and unchanged media URLs. Desktop controls remain visible. Browser fixture metadata now accurately describes that portrait. The final browser run built the frontend successfully; application typechecks and API build are separately checked before push. These are local Chromium tests, not a guarantee of every physical device or deployed configuration. No production database changes performed. Owner authorized commit/push to main for this correction; untracked handover prompt remains untouched.


## PostgreSQL integration checkout — 2026-12-15

Owner authorized reconciliation in a separate worktree without production access, push or deployment. `codex/postgresql-integration` starts at baseline `c132afc`; it combines the PostgreSQL-only candidate with the current original admin interface changes. The two browser-test changes merged after temporary line-ending normalization. Original checkout, historical migration SQL and production remain untouched. The old project-history instructions describe past Prisma and SQLite stages, not the current runtime. The Vercel guide now describes direct `pg` and local PostgreSQL. Full verification and any follow-up fixes must be recorded before this candidate is treated as ready.

Integration verification: application, Vercel, API tooling and browser tooling typechecks passed; application build and local Vercel configuration check passed. The initial combined API run passed 436/437; the fixture tooling test timed out while the browser server occupied its fixed port. The affected PostgreSQL tooling file then passed both tests when run separately. Frontend unit tests passed 381/381. Reconciled browser suites initially passed 66, skipped 8, and failed two phone sales-grid assertions because the test had left the viewport at desktop width. The viewport was restored before the assertion and both affected phone tests passed on rerun. The original broader candidate report remains separate evidence. The root test script was changed to stop on API failures rather than masking them with a later workspace result. The pg 8 client reported concurrent-query deprecation warnings; investigate before a future pg 9 upgrade. These are local results, not live Supabase, Storage or Vercel acceptance.

Final local integration verification, 2026-12-15: serialized shared-client transaction reads in category inspection and order relations. With deprecation tracing enabled, a sequential full run passed 437 API tests and 381 frontend tests without the previous pg concurrent-query warning. Typechecks, API/browser tooling checks, local Vercel configuration check, build and npm audit (zero findings) passed. The earlier browser-suite results and skips remain as recorded above. No production access, migration, deployment or push was performed.
