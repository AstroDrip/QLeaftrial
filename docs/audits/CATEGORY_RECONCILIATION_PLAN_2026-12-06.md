# Prompt 1 category reconciliation — plan and implementation record

Status: the pre-implementation plan was reported before category changes. Implementation and automated regression checks are complete; native Edge acceptance checks also passed. Additive migration files, relational API/static catalogue, admin controls, hierarchy navigation and guarded reconciliation are in the working tree. Prompts 2 and 3 remain deferred. No production migration or deployment is authorized.

Owner decisions received in chat: one assignment per product; assign the four Garden Materials products directly to that root; retain CSV ownerPriority values even for uncertain matches, while retaining review flags. No Garden Materials child categories were invented.

Verified so far: full typecheck; 13 tests across six isolated PostgreSQL files with all 18 migrations; three hierarchy unit tests; workbook-derived isolated SQLite snapshot with 124 products, 280 media, 90 zero prices and seven unpublished drafts. The category import ran twice on that copy and retained exactly 124 links, with all Product/ProductMedia/Inventory fields unchanged by the importer. Eleven assignments are marked for review. Timestamp values were normalized to SQLite's Prisma millisecond storage format when constructing the isolated fixture; the original workbook was not changed. This is not evidence of live production state or its inventory, which was not in the workbook export.

`apps/api/scripts/reconcile-categories.ts` requires either `--sqlite=<existing.db>` or `--postgresql`. PostgreSQL uses DATABASE_URL from the environment; writes additionally require `--approved-production-category-write` after explicit owner approval. It defaults to dry-run, and `--apply` permits category-only writes inside a transaction after exact ID/SKU/slug/publication/count checks. A conflicting existing association aborts instead of overwriting later admin decisions. The current development database is not an approved matching target and was not replaced or migrated.

## Authority and conflicts

Use the supplied `QLeaves_Product_Category_Placement_Plan_CORRECTED.csv`, `QLeaves_Category_Reconciliation_and_Migration_Design_CORRECTED.xlsx`, and correction note from `C:/Users/HP/Downloads/`. The uncorrected filenames in the request refer to these supplied corrected files.

Corrected CSV SHA-256: `806011e387b67756c76b4f8b9b5619bf6b71c1a790b84ca9e2698d699b69e273`.

The latest chat clarification is authoritative: **enforce one subcategory per product**, including subsequent admin edits. Retain the explicitly requested Category/ProductCategory relational architecture, but constrain ProductCategory.productId to be unique in addition to its composite primary key. Do not add a second parent assignment. Parent listings derive membership through the child's parent.

The workbook Overview and Migration Design still contain superseded instructions about multiple placements. Its corrected Product Placements sheet and CSV agree on all 124 assignments. Do not execute workbook SQL or treat its design prose as instructions overriding the chat.

Garden Materials is the owner-approved exception: its four products link directly to the root. The CSV's repeated `subcategory = Garden Materials` does not create a child or self-parent.

## Verified evidence

| Source | Products | Media | Zero prices | Unpublished | ID reconciliation |
| --- | ---: | ---: | ---: | ---: | --- |
| Workbook Product Catalogue / Media Records | 124 | 280 | 90 | 7 | CSV contains exactly these 124 unique product assignments |
| Local `apps/api/prisma/dev.db`, read-only | 123 | 278 | 0 | 0 | No product IDs match the supplied CSV |

Workbook media has zero orphan product references. All seven unpublished records are Bougainvillea variants: Pink and Cream, Orange, Apricot, Purple, White, Orange (Tall), Red. The workbook is an exported baseline, not proof of current production state. The local database must not be overwritten, matched by guessed names, or represented as the supplied baseline.

Placement totals: Indoor Premium 12; Office Plants 27; Gift Plants 51; Hanging Plants and Succulents 18; Outdoor Flowering Plants 11; Fruits and Herbs 1; Garden Materials 4. Jasmine Varieties and Climbers and Trees currently have no assigned records. Empty categories remain visible without fabricated products.

## Inspected repository conventions

- SQLite: `apps/api/prisma/schema.prisma`; PostgreSQL: `apps/api/prisma/postgresql/schema.prisma`. Both have string Product IDs with Prisma `cuid()` generation, unique SKUs/slugs, legacy category/categoryAr strings, media, inventory and current Prompt 1 ProductSpace relations.
- PostgreSQL migrations are under `apps/api/prisma/postgresql/migrations/`, ordered from `0_init` through the current working-tree `9g_release1_content_discovery`. Add `9h_category_hierarchy`; do not rewrite earlier migrations.
- No `@map` or `@@map` overrides were found in the PostgreSQL schema. Existing quoted table names are `Product`, `ProductMedia`, etc. IDs are TEXT, not UUID. Prisma generates CUIDs in application code; do not introduce `gen_random_uuid()`.
- Existing ProductSpace uses a composite primary key. Category can use `@id @default(cuid())`; ProductCategory needs no synthetic ID. Explicit FK names/indexes follow current migrations.
- Category consumers include public/API queries and facets, static catalogue and homepage bootstrap, search index/ranker, homepage shelves, navigation, localization, product breadcrumbs/related listings, admin writes, seed/import/photo preparation, fixtures and tests. Shared definitions are re-exported into the web app.
- Middleware `category` logging and blog editorial categories are unrelated concepts and must not be converted into product taxonomy.

## Proposed implementation and exact file manifest

All paths below are repository-relative. This manifest covers the category change, not earlier Prompt 1 edits.

### Schema, migrations and reconciliation

- Modify `apps/api/prisma/schema.prisma` and `apps/api/prisma/postgresql/schema.prisma`.
- Add `apps/api/prisma/migrations/20261206160000_category_hierarchy/migration.sql` and `apps/api/prisma/postgresql/migrations/9h_category_hierarchy/migration.sql`.
- Add `apps/api/src/lib/category-hierarchy.ts` for the eleven owner-supplied category definitions and shared relation helpers.
- Add `apps/api/src/lib/category-reconciliation.ts` for identity validation, dry-run planning, association-only writes and preservation verification.
- Add `apps/api/scripts/reconcile-categories.ts`; default to dry-run, require an explicit local/test target for execution in this task.
- Add `apps/api/prisma/category-placement-plan.csv` as a verbatim copy of the corrected CSV, with its provenance/hash recorded here.
- Modify `apps/api/src/lib/schema-check.ts` to include the new required tables.

Category fields: id, slug (unique), name, optional nameAr, parentId, sortOrder, isActive, timestamps. ProductCategory fields: productId, categoryId, ownerPriority, sortOrder, optional review metadata. Composite primary key `(productId, categoryId)`, additional unique productId for the confirmed one-assignment policy, and category/order indexes. Enforce valid parent/leaf assignment and reject self-parent/cycles through controlled writes. Category deletion must not silently discard active assignments.

The schema migration only adds tables, indexes and foreign keys. Seed the eleven categories through Prisma, which generates CUIDs; resolve by stable slugs. A separate transactional reconciliation inserts associations only after validating IDs, SKUs and slugs against the corrected plan. Abort on mismatches, duplicates, unresolved policy or data drift. Never update Product, Inventory, ProductMedia or their timestamps. Re-running must be idempotent and must not silently overwrite later admin decisions.

### API, catalogue, importer and search

Modify:

- `apps/api/src/lib/shop-categories.ts`
- `apps/api/src/lib/catalogue.ts`
- `apps/api/src/lib/home-bootstrap.ts`
- `apps/api/src/lib/home-shelves.ts`
- `apps/api/src/lib/product-search.ts`
- `apps/api/src/modules/products/product.schemas.ts`
- `apps/api/src/modules/products/product.service.ts`
- `apps/api/src/modules/products/product-search-index.ts`
- `apps/api/src/modules/admin/admin-product.schemas.ts`
- `apps/api/src/modules/admin/admin-product.service.ts`
- `apps/api/prisma/import-catalog.ts`
- `apps/api/prisma/seed.ts`
- `scripts/catalogue/plant_catalogue.py`
- `scripts/catalogue/process_plant_photos.py`

Expose relation-backed category identity/path/priority, aggregate parents without duplicate products, and count published products only. Default category listings order by ownerPriority descending, association sortOrder ascending and stable product ID. Explicit customer price/name sorts remain explicit alternatives. Owner priority never changes Product.featured. Homepage category sections use association order; featured remains a separate merchandising choice.

Retain legacy strings intact in storage for compatibility. No legacy customer-facing fallback after cutover. Version and regenerate static catalogue/bootstrap so old snapshots cannot silently restore legacy categories. Unassigned existing products remain in All Products/search; new import items must have an explicit category or remain visibly awaiting classification. Existing SKU imports must preserve all fields and associations.

### Storefront and admin

Modify:

- `apps/web/src/features/catalog/shop-categories.ts`
- `apps/web/src/features/catalog/use-shop-categories.ts`
- `apps/web/src/features/catalog/product-types.ts`
- `apps/web/src/features/catalog/product-api.ts`
- `apps/web/src/features/catalog/catalogue-types.ts`
- `apps/web/src/features/catalog/catalogue-client.ts`
- `apps/web/src/features/catalog/catalogue-view.ts`
- `apps/web/src/features/catalog/localize-product.ts`
- `apps/web/src/features/catalog/CatalogPage.tsx`
- `apps/web/src/features/catalog/ProductPage.tsx`
- `apps/web/src/features/catalog/ProductCard.tsx`
- `apps/web/src/features/catalog/catalog.css`
- `apps/web/src/components/ShopMenu.tsx`
- `apps/web/src/components/SiteHeader.tsx`
- `apps/web/src/features/home/HomePage.tsx`
- `apps/web/src/features/home/CategoryRail.tsx`
- `apps/web/src/features/home/home.css`
- `apps/web/src/features/admin/admin-api.ts`
- `apps/web/src/features/admin/AdminProductsPage.tsx`
- `apps/web/src/content/locales.ts`
- `apps/web/src/styles/global.css`

Render three top-level groups and their eight supplied children consistently in desktop/mobile navigation, filters and breadcrumbs. Keep two product columns on mobile. Admin selects one leaf and edits association priority/order separately from Featured; no free-text taxonomy creation. Preserve existing Arabic product content. New category translations need a documented translation review; do not overwrite legacy Arabic values. Keep existing route structure and Vercel preview configuration.

### Verification and documentation

Add `apps/api/tests/category-hierarchy.test.ts`, `apps/api/tests/category-reconciliation.test.ts`, and `apps/api/tests/pg/category-hierarchy-postgresql.test.ts`. Modify existing `apps/api/tests/shop-categories.test.ts`, `products.test.ts`, `admin-products.test.ts`, `admin-product-edits.test.ts`, `import-catalog.test.ts`, `product-search.test.ts`, `product-search-api.test.ts`, `home-bootstrap.test.ts`, `home-shelves.test.ts`, and `sitemap.test.ts`; update migration/table expectations in `apps/api/tests/pg/admin-paging-postgresql.test.ts` and `apps/api/tests/pg/backup-postgresql.test.ts` where applicable.

Update the existing web tests beside ShopMenu, HeaderSearch, HomePage, HomeShelves, CategoryRail, CatalogPage, ProductPage, AdminProductsPage, catalogue-view, catalogue-store and catalogue-fallback. Add `apps/web/src/features/catalog/category-hierarchy.test.ts`. Extend `scripts/release1-visual.mjs` for hierarchy and mobile/RTL inspection using native Edge CDP, never Playwright. Update `PROJECT_STATUS_AND_CHANGELOG.md`, this report and `docs/deployment/operator-checklist.md` with results and rollout requirements.

Test acceptance:

1. Exactly three roots, eight correct children, parent aggregation and empty categories; invalid parent, cycles and second product assignment rejected.
2. Reassignment retains one Product and all media; composite duplicates and orphan links rejected. The earlier request for multi-category tests is superseded by the owner's explicit single-subcategory clarification.
3. Owner-first ordering follows the supplied association order; non-owner products remain after it; Featured stays unchanged.
4. On an isolated copy of the workbook baseline: 124 products, 280 associated media, all 90 original zero prices and all seven unpublished drafts remain byte/value-equivalent. Compare every Product/Media field and media foreign key, not counts alone. Separately verify real fixture inventory preservation; the workbook does not provide inventory rows.
5. Dry-run detects the current local ID/count mismatch without writes; missing/ambiguous owner names never create products or claim exact matches.
6. API/static catalogue/search/admin parity, old-field compatibility without legacy UI fallback, draft privacy, importer repeatability, parent/leaf facets and stable pagination.
7. Full typecheck, relevant API/web suites, isolated PostgreSQL migration/constraint tests, SQLite migration drift, production build and Vercel config check. Native Edge viewport checks at 390/768/1440, English/Arabic. Do not certify current production from isolated tests.

## Owner-data gaps and required decisions

- Garden Materials: Leca, Potting soil, Spring Pro Florist Fertiliser for Flowering Plants, White pebbles. No supplied child categories. Owner approved direct-root links; a future child list remains outstanding.
- Related/format candidates remain confirmation tasks even where CSV reviewRequired is false: Monstera size, ZZ bushy/big-pot form, Chamaedorea/Bamboo Palm species and form, Pothos N'joy versus generic Pothos/Eppipeemnum, Boston Fern versus hanging Nephrolepis, Succulent versus Cactus, and Orange (Tall) Bougainvillea versus “Big Boughnvilea”. Their current product records and publication states must not change.
- Five ambiguous owner names: Bingonia radicans, Blue bell, Cassia, Kinar sidra tree, Bucida. Workbook separately lists 55 missing owner entries. Preserve the full workbook gap list as the review reference; create no substitute products.
- The CSV includes provisional assignments for existing non-owner products. Treat these as the supplied placement proposal, not botanical verification. Keep the supplied CSV priority as explicitly approved; do not claim related candidates are exact owner matches.
- The target data source must be confirmed before applying associations: the local database is not the workbook export. An isolated reconstruction can test preservation of the supplied snapshot; it cannot verify live production or recover omitted inventory.

The earlier proposed manifest and gap list above are retained as the pre-implementation record. The Garden Materials and priority decisions are now settled as recorded at the top. Botanical/name/format uncertainties remain review tasks; keeping CSV priority does not make them exact matches. Production application and deployment remain separate, explicitly approved actions after a current read-only preflight and backup.
