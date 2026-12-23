# QLeaves — current project record

**Checkpoint: December 21, 2026.** This document records current architecture, owner requirements and release safeguards. Older implementation diaries and superseded database instructions have been removed. Git history is not the operating manual.

## Active architecture

- Storefront: React + Vite. API: Node.js + Express.
- Database: PostgreSQL only. All API database access uses direct parameterised queries through the "pg" package; schema, migration, backup and verification tools are PostgreSQL-native.
- Production database: Supabase PostgreSQL. Local automated tests and setup use disposable PostgreSQL 17. Do not use production credentials for ordinary development.
- Schema management: 29 project-owned PostgreSQL SQL migrations live in "apps/api/database/postgresql/migrations". The source runner verifies the ordered migration prefix and SHA-256 checksums using "qleaves_schema_migrations". Remote migrations are not automatic.
- Product data is authoritative in PostgreSQL. "apps/api/data/catalogue/" contains reviewed import/reference inputs, not a live database snapshot.
- Product media metadata is stored in PostgreSQL "ProductMedia"; image objects are stored in Supabase Storage. Preserve existing URLs, photo ordering, crop metadata and photo-key grouping.
- Vercel is the current production hosting path. Render work remains a separate, unapproved deployment workstream; do not edit its worktree while developing on "main".

## Catalogue and ecommerce rules

- QLeaves is a Qatar plant ecommerce storefront. Customer-facing prices are in QAR.
- A zero product price means **Price coming soon** and is not orderable; it does not mean out of stock.
- Product publication, prices, names, descriptions, categories, heights and media must not be changed as a side effect of unrelated photo or infrastructure work.
- The reseller checks availability manually. Do not add stock inventory or make stock availability a checkout blocker.
- Payment methods are Cash on Delivery and manual Fawran/account transfer. A payment reference alone does not verify payment.
- Preserve the existing order, payment, audit, notification and customer-review safeguards.
- Customer checkout email is optional (blank/omitted email is stored as `NULL`); admin order notifications remain independent of customer email.
- Confirmed sales reports exclude delivered orders with `priceConfirmationPending = TRUE`.
- Customer reviews are order-level: one `OrderReviewInvitation` per delivered order (when customer email is present), one `Review` (`Review.orderId`), and `ReviewProduct` rows linking each distinct purchased product so the shared review appears once per associated product page and once in Customer Stories.
- Outdoor plant price confirmation uses an additive per-unit surcharge (`OrderItem.priceSurchargeQar`), keeping the original unit price recoverable as `unitPriceQar - priceSurchargeQar`. Delivery (`DELIVERED` / `completed`) is blocked by the backend (`409 PRICE_CONFIRMATION_PENDING`) until all required outdoor surcharges are confirmed.

## Release and data safety

- Do not reset, seed, re-import, truncate or bulk-update the live catalogue.
- Do not alter Supabase, production data, DNS, Vercel configuration, deployment state, credentials or customer communications without explicit owner approval.
- Before any production schema change: verify the exact migration prefix read-only, make and test a current database backup, preserve Storage recovery separately, rehearse on disposable PostgreSQL, and compare retained records before and after.
- A code rollback does not reverse a database migration. Plan database recovery separately. Keep the project migration SQL byte-for-byte stable; new migrations require explicit review.
- Do not commit, push or deploy until the owner approves the verified local result.

## Local verification

Run from the repository root with Node.js 24 and the locked npm dependencies:

~~~powershell
npm test
npm run typecheck
npm run typecheck:tools -w @qleaves/api
npm run typecheck:e2e -w @qleaves/web
npm run build
~~~

The normal API suite and focused PostgreSQL suite use disposable PostgreSQL fixtures. Never point these tests at the production database.

## Current migration inventory

The current repository contains 29 ordered PostgreSQL SQL migrations, from "0_init" through "9s_outdoor_price_surcharges".
