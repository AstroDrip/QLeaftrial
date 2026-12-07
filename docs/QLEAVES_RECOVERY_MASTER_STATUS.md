# QLeaves recovery master status

Updated: 2026-12-07. Active objective: recover the production catalogue under the owner's explicit safety gates. No production write has occurred in this continuation.

## Resume point and Git

- Branch main, starting and fetched remote commit f8c5269 (`test 0.6`), no divergence. Previous checkpoint 939cb69 remains intact.
- f8c5269 contains the exact About copy/layout, three-card desktop rail, carousel controls/tests, cleanup of two disposable files, photo coverage report and 9f rollout documentation. These edits are not recreated.
- Existing untracked user files: export-qleaves-products.py, qleaves-production-restore/{Product,ProductMedia,Inventory}.csv, qleaves-products-report.json, qleaves-recovery-audit.csv, recovered-products.csv, recovery-media-inventory.json. Preserve, inspect, never bulk-add them to Git.
- Earlier closure checks: 23 initial focused web tests, 64 broader web tests, 10 photo/admin-blog tests, two blog-page tests and 15 API tests passed; typecheck/build/config passed. Final new viewport run was blocked by approval-review usage availability, not executed. Older checkpoint browser evidence is not evidence for the closure edits.

## Protected recovery source

- qleaves-recovery-20261207.db opened read-only; integrity_check = ok.
- SHA-256: 4a3ea32216b68058126c406f7e7ddddd36c17b15890e32c04131d3a1d0f83062.
- Product 123; ProductMedia 278; Inventory 123; published 123; zero-priced 0.
- Legacy categories: Indoor Plants 76, Table Top Plants 28, Outdoor Plants 12, Gift Plants 4, Garden Accessories 3.
- Original inventory: 114 at 10, four at 9, two at 7, one each at 6/8/0. These are not verified physical stock. Approved restoration quantity is zero for every recovered/new product.
- Existing CSV row counts agree (123/278/123); full field comparison pending. SQLite Product has 27 columns; ProductMedia lacks newer nullable photoKey/contentHash columns. Inspect PostgreSQL metadata before generating inserts.
- Do not merge the older 124/280 export into this source. Do not modify this DB, dev.db, existing CSVs or the compressed backup.

## Production safety gates

Local configuration has PostgreSQL provider, DATABASE_URL, DIRECT_URL and Supabase URL/keys. Runtime URL uses pooler port 6543, migration URL pooler port 5432. No values or credentials recorded here. Presence does not prove deployed runtime target identity.

Pending: live target identity, deployed runtime connection verification, current counts/migrations/schema, production backup/export validation. Stop before writes if any Product/ProductMedia/Inventory/ProductCategory rows exist or target identity is unresolved.

## Remaining phases

1. Read-only production/source/backup audit; update this document and checkpoint.
2. Independently validate 89 owner names, reliable matches and uncertain candidates. Do not assume 20/69 totals. Preserve variants, IDs, prices, translations, media. Exact owner-name changes only for reliable matches; former names become aliases.
3. Deterministic working-copy generator, guarded SQL transaction and isolated PostgreSQL tests. New owner drafts unpublished, zero price/cost/stock, no fabricated content/media; exactly one category where resolved.
4. Fresh verified production backup and immediate target/count recheck; only then authorized restoration transaction. Preserve unrelated production data.
5. Integration: new root labels Indoor Plants / Outdoor Plants / Garden Tools and Materials, static images, stock safety, live API/admin checks and deployment state.
6. Owner reconfirmed on 2026-12-07: delivery charges are confirmed by the team for every order; do not restore the QAR 150 threshold. Reusable downloaded asset remains unchanged. No real order/payment/email testing.

## Deployment/import status

Import: not prepared/executed yet. Production deployment: not performed. No migration rerun.

## Phase 1 verified results

- Fetched origin/main: f8c5269, identical to local main. Reviewed its complete 14-file change and preceding checkpoint history.
- Existing three CSVs match every source field and row; no mismatches. All 278 referenced media paths exist and are tracked. Repository has 288 tracked plant assets; ten unreferenced files retained.
- Older backup found in Documents/QLeavesBackups/qleaves-pre-migration-20261205-035532.json.gz, 47,152 bytes, created 2026-12-04T22:25:36.231Z; SHA-256 f0962138fb6c6c2fd2a6319abac9f7f84140a2ffe7b45d3cdddcb0394a9076bb. All reported row counts agree with readable JSON data: 14 tables/562 rows, including 124 Product/280 ProductMedia/124 Inventory. Includes private operational/admin data; never commit it. Product IDs overlap the recovery source by zero, slugs by 123. Backup has 90 zero prices/seven drafts versus recovery's zero zero-prices/all published. It is a different snapshot, not an incremental merge source. Can reference its extra record only with separately approved reconciliation; do not restore it wholesale. Archive creation date is later than recovered product row timestamps but earlier than the recovery file copy date; neither proves the two databases share identity.
- Read-only production query succeeded using the CA certificate linked by official Supabase documentation, with TLS certificate/hostname verification enabled. System trust alone failed; verification was not disabled. Certificate source: https://supabase.com/docs/guides/integrations/build-a-supabase-oauth-integration/database-token-access-for-trusted-partners .
- Local runtime/migration configuration agrees on project/database/public schema. Target fingerprint: e497fffd42b4e0907e2502c6b667109ef5cec924c9650320162a733c98b73531. Actual database/current_schema match. Deployed Vercel environment identity still requires confirmation; question pending.
- Live counts: Product 0, ProductMedia 0, Inventory 0, ProductCategory 0, Category 11, Order 0, OrderItem 0, AdminUser 0, StoreSettings 1. All 18 migrations applied through 9h. Eleven category IDs/slugs/names/parents match the latest owner table. ProductCategory has composite primary key plus UNIQUE(productId). No catalogue-restoring migration is needed.
- Fresh consistent read-only production backup saved in ignored test-results/recovery/production-before-restore-2026-12-06T22-28-01-345Z.json.gz; 3,065 bytes, SHA-256 63f676ddbbe243bda8f0e244456d41bdbacb387f04d7f32ee34b29330d1e8ecd. Gunzip/JSON/all table row counts verified. Contains 21 tables: categories 11, migrations 18, settings 1, rate-limit buckets 2, others 0. A fresh immediate pre-import check remains mandatory.
- Live metadata and backup verification reports remain local in ignored test-results/recovery. No database data was changed. Production admin is absent; secure production admin bootstrap is a separate access prerequisite, never copy development accounts.

## Phases 2/3: reviewed restoration and stock safety

- Owner confirmed Vercel production DATABASE_URL/DIRECT_URL match the current local target host/database/public schema. Both local runtime (6543) and migration (5432) connections independently passed live read-only identity/category/empty-table checks. Deployed environment values were owner-confirmed, not independently exported from Vercel.
- Owner explicitly chose **block ordering for zero-stock products**. Server now rejects stale-cart submissions if quantity is zero or missing; cart store/button and product messaging also block them. Positive-stock shortage/reservation behavior remains unchanged.
- Exact 89-name owner manifest extracted from the latest supplied prompt. Independent source-name/scientificName/description review yields 20 reliable reused plants, 11 uncertain drafts, 58 missing drafts. Three existing materials retained. Final expected totals: 192 Product (123 published, 69 unpublished), 278 ProductMedia, 192 Inventory (all zero), 190 unique ProductCategory; ownerPriority 92 including private drafts/materials. Two unassigned source products: QL-025 and QL-038; their source notes explicitly state uncertain identity. They remain visible in All Products. No production import yet.
- scripts/qleaves-recovery/build_qleaves_restore.py reads a fingerprint-verified separate working copy; never changes originals. SQL artifact and manifest contain product data only. docs/QLEAVES_RECONCILIATION_FINAL.md records every owner match/draft and evidence.
- Three isolated PostgreSQL tests pass: conflicting category rolls back, complete canonical field fingerprints/counts match, repeated restoration safely refuses. A Windows newline conversion defect was caught and corrected before production execution; .gitattributes now preserves the import artifact bytes. UTC test-driver timestamp handling is explicit.
- Focused stock/product tests passed except obsolete expected labels/zero-stock expectations, which were updated to the owner's latest decisions and rerun. API order-integrity and category-preservation tests passed (14 tests combined); seven hierarchy/navigation unit tests passed. Root typecheck and production build passed; existing MapLibre bundle warning remains.
- Reusable production executor defaults to read-only. Apply requires the reviewed target/source/SQL hashes, verified TLS CA, matching runtime/migration connections, all migrations applied, empty catalogue and exact categories. It writes/verifies a fresh private backup, locks protected tables, verifies their fingerprints within the import transaction, saves exact executed SQL/hash/timestamp and post-check results. It will not run until the zero-stock guard is deployed.
- Admin email/password setup question is pending; credentials must be configured locally, never pasted into chat or committed. Existing seed would introduce development catalogue/account data, so it must not be run against production.
