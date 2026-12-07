# QLeaves recovery master status

Updated: 2026-12-07. Production catalogue restored at 05:51:56 UTC (11:21:56 IST). Read-only database, public API and 48 live viewport checks passed. First production admin created; live login/session/logout verification passed. Earlier phase notes below are historical checkpoints, not current blockers.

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

Completed: local target identity, owner confirmation of deployed runtime target, counts/migrations/schema and fresh backup validation. The catalogue is now nonempty: do not rerun the restoration. Its empty-table guard must remain enforced.

## Remaining phases

1. Read-only production/source/backup audit; update this document and checkpoint.
2. Independently validate 89 owner names, reliable matches and uncertain candidates. Do not assume 20/69 totals. Preserve variants, IDs, prices, translations, media. Exact owner-name changes only for reliable matches; former names become aliases.
3. Deterministic working-copy generator, guarded SQL transaction and isolated PostgreSQL tests. New owner drafts unpublished, zero price/cost/stock, no fabricated content/media; exactly one category where resolved.
4. Fresh verified production backup and immediate target/count recheck; only then authorized restoration transaction. Preserve unrelated production data.
5. Integration: new root labels Indoor Plants / Outdoor Plants / Garden Tools and Materials, static images, stock safety, live API/admin checks and deployment state.
6. Owner reconfirmed on 2026-12-07: delivery charges are confirmed by the team for every order; do not restore the QAR 150 threshold. Reusable downloaded asset remains unchanged. No real order/payment/email testing.

## Deployment/import status

Import completed and independently verified. Stock-safety commit 1ab0684 deployed successfully before import; its live JavaScript bundle contains the zero-stock availability message. Reviewed catalogue artifacts checkpoint e4636b4 was pushed. No migration rerun.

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

## Phase 4 completed: production restoration

- Guarded transaction committed at 2026-12-07T05:51:56.581Z. Counts: Product 192 (123 published recovered products and 69 unpublished owner drafts), ProductMedia 278, Inventory 192 (all zero), ProductCategory 190, Category 11. Owner-priority associations: 92. QL-025 and QL-038 remain unassigned pending identification.
- Fresh backup: `test-results/recovery/before-import-2026-12-07T05-51-52-082Z.json.gz`, 3,011 bytes; SHA-256 `5219571ac048c64c2dd2d4f27cb74539c4616548f159d6a7d99c2c1d4436c62e`. Gzip, JSON and table counts verified before import.
- Reviewed base SQL SHA-256: `dfe5b3f5f70141d0a9457eb481295bbf9a56632c1ebb5a098d5c7c393e2148e4`. Executed SQL with protected-table guards: `test-results/recovery/executed-2026-12-07T05-51-52-082Z.sql`, SHA-256 `e17d9dbb83de110be7fbacdcf46dd78a0ec4e3e55a6d4ce0acb687aca2532619`.
- Independent post-import canonical field fingerprints match all 192 products, 278 media records, 192 inventory records and 190 category associations. Duplicate SKUs/slugs, orphan media/inventory and multiple category assignments: zero. Protected operational-table fingerprints remained unchanged; rate-limit buckets were excluded because live requests update them. Orders 0, OrderItems 0, AdminUser 0, StoreSettings 1.
- Private backup and verification files remain ignored locally. No credentials or operational backup data were committed.

## Phase 5: public integration checks

- Public GET/HEAD verification passed at 2026-12-07T05:56:23.902Z. Catalogue and pagination expose exactly 123 unique published products, all with zero stock. Two product detail endpoints match catalogue IDs.
- All 278 referenced media URLs return successful image responses. All 11 category filters return consistent membership and owner-first first-page ordering. Public root counts: Indoor Plants 106, Outdoor Plants 12, Garden Tools and Materials 3; two unassigned products remain accessible through All Products.
- English case variants, original-name alias, Arabic and mixed English/Arabic Monstera searches passed. The report is `test-results/recovery/live-smoke.json`; the reusable check is `scripts/qleaves-recovery/verify-live.mjs`.
- Owner reconfirmed delivery charges must be confirmed by the team for every order. No QAR 150 free-delivery threshold is restored.
- All five delivery-charge regression tests passed, including totals below/at/above QAR 150, ignored client-supplied fees, admin fee confirmation and edited orders. Initial sandbox run could not connect to its local test server; rerun with localhost permission passed.
- Native Edge CDP live layout audit passed 48 combinations: six routes (home, shop, category, product, About, Services), English/Arabic and widths 320/390/768/1440. No horizontal overflow or enabled add-to-cart buttons; Arabic direction is RTL; mobile product grids have two columns. Homepage shows two complete category cards at 320/390/768 and three at 1440 in both languages. No Playwright, screenshots, cart fabrication or order submissions used. Report: `test-results/recovery/live-layout.json`. This checks geometry and disabled controls; it does not constitute a complete accessibility audit or visual image review.
- First production admin created on 2026-12-07 using owner-supplied local credentials and the guarded bootstrap helper. Password stored as an Argon2 hash; credentials were not printed or committed. Live HTTPS login returned 200, authenticated session returned 200, and test-session logout returned 204. Vercel uses the shared database account; seed environment variables are not required there. Checkpoint f1589cc deployed successfully.
- Remaining: broader interactive accessibility and final visual review are not claimed complete. No real order, payment or customer message was submitted. Stock must be owner-confirmed before ordering can resume; 69 drafts still need owner data and review, and two unidentified recovered products need category confirmation.

## Prompt 1 editor and Services follow-up

Owner approved finishing existing storefront/blog/admin flows, modestly expanding confirmed Services content and keeping new production articles unpublished. See `docs/audits/PROMPT1_FINAL_EDITOR_REVIEW.md` for changes, focused regression evidence and isolated browser verification. Commit cf7a91a deployed successfully. Production Storage configuration and eight scoped upload/privacy checks passed on 2026-12-07; all temporary test objects and the unpublished verification draft were removed. No Prompt 2/3 work or production article publication was performed. Owner stock/content/identity gaps remain open.
