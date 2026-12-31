# QLeaves

React storefront and Node.js/Express API for QLeaves Qatar.

Start with the [single project record](PROJECT_RECORD.md): current requirements, history, verification, security and the final C2 release procedure. Technical setup guides are linked there. Do not seed or baseline the live database.

## Run locally

Requirements: Node.js 24 and npm.

```bash
npm ci
npm run setup
```

`setup` launches a fresh disposable PostgreSQL 17 demo and both development servers. Its random demo admin password is printed locally. The cluster and its demo edits are temporary; do not use this as a persistent catalogue. The storefront is at `http://localhost:5173`, API at `http://localhost:3000`. For persistent private data use the [private local copy procedure](docs/deployment/local-production-copy.md) and its guarded preview. Never run ordinary development with production credentials. The API uses direct parameterised `pg` queries; no database client-generation step is part of the build.

## Qatar storefront setup

The admin dashboard stores the business registration and license identifiers, registered address, and customer-service contacts. Delivery is available. Orders below QAR 150 require delivery-fee confirmation before payment; orders at or above QAR 150 receive free delivery.

The site supports Arabic and English and uses `https://qleaves.qa` as its canonical domain. A deployment owner must verify domain registration and valid HTTPS. Payment options are Cash on Delivery and manual Account Transfer; the application does not automatically verify bank payments. Website changes do not establish regulatory compliance; confirm licensing, agricultural requirements, disclosures, and policy wording with official Qatar authorities or a qualified adviser.

## Deploy

Vercel and Supabase setup, environment variables, database initialization,
custom-domain/DNS setup, and deployment health checks are documented in
[`docs/deployment/vercel-supabase.md`](docs/deployment/vercel-supabase.md).

## Verify

```bash
npm test
npm run test:pg -w @qleaves/api
npm run typecheck
npm run build
```

`npm test` runs the frontend and all API tests. The API suite uses a disposable PostgreSQL 17 cluster and the project-managed PostgreSQL SQL migration runner. `npm run test:pg -w @qleaves/api` runs the focused PostgreSQL regression subset. Browser tests start a separate disposable cluster and simulated providers.

Additional read-only TypeScript audits:

```bash
npm run typecheck:tools -w @qleaves/api
npm run typecheck:e2e -w @qleaves/web
```

These audits include the scripts and test sources that the normal application
build does not check. They are separate from the production build; resolve any
reported diagnostics before promoting them to mandatory release checks.

The old `publish-demo-drafts.ts` and `move-database.ts` one-off utilities are
retired. Do not invent demo prices or restore inventory. For database backup and
local restoration drills use `apps/api/scripts/backup.ts` (export and drill);
Storage objects require their own backup. The historical recovery SQL, manifests
and migrations are retained and must not be rewritten or run against an
incompatible schema. Render staging requires a separate Supabase project; do not
copy or expose production customer or order data there.

The reviewed baseline contained 30 project-managed PostgreSQL migrations through `9t_green_spaces_projects`; this source adds `9u_manual_customer_story_consent` as migration 31. It is not applied to Supabase. For destructive migrations, rehearse on a disposable database, verify backups and plan a coordinated application/database cutover before applying the migration.

Vercel remains the currently serving production path. The owner must disable automatic production and preview Git deployments/hooks in Vercel settings while preserving the current deployment and scheduled worker. Render is a staging-only workstream: its services require separately provisioned staging credentials and must not use production data.

## SEO implementation

Initial route metadata is rendered by `apps/api/src/modules/seo/page-metadata.ts` before the storefront JavaScript loads. Keep its shared page copy in `apps/api/src/lib/public-page-seo.ts` synchronized through imports in the web pages. Product schemas use public product data and published reviews only; offers require ordering to be enabled and a positive saved price. Never infer stock, ratings or prices. Category indexing requires an active category tree, published products and collection copy. The `test-test` article remains directly reachable but is noindexed and excluded from public listings and the sitemap. See [SEO decisions](docs/seo/SEO_DECISIONS.md).

## Order-level reviews and outdoor plant price confirmation

### Why the changes exist

- **Order-level customer reviews:** The earlier review workflow sent one combined email containing separate review links for each order item. Customers now receive one private order-level link, submit one rating and one comment, and the resulting `Review` record is associated with every distinct purchased product in the order.
- **Additive outdoor plant surcharges and delivery protection:** The earlier outdoor price-confirmation flow replaced the item's unit price outright. The admin now enters an additional per-unit surcharge on top of the original saved unit price, and the backend refuses to transition an order to `DELIVERED` until all required outdoor surcharges are confirmed.

### Order-level review architecture

- **Database model (`9r_order_level_reviews`):**
  - `Review.orderId` links an order-level review to its `Order` (`ON DELETE SET NULL`), with a partial unique index preventing more than one order-level review per order.
  - `ReviewProduct(reviewId, productId)` stores the many-to-many association between one `Review` and each distinct purchased product (`ON DELETE CASCADE` on both sides, so deleting a product removes only the join row while preserving the `Review`).
  - `OrderReviewInvitation` stores one active invitation per delivered order (`WHERE "revokedAt" IS NULL`), with SHA-256 `tokenHash` and AES-256-GCM `tokenCipher`, RLS enabled, and privileges revoked from `PUBLIC`, `anon`, and `authenticated`.
- **Lifecycle & email:**
  - `createDeliveryReviewInvitations` (`apps/api/src/modules/reviews/review-invitations.service.ts`) creates at most one active `OrderReviewInvitation` and one `REVIEW_INVITE` outbox job (`order-review-invitation:<id>`) when an order transitions to `DELIVERED` and has a non-empty customer email. Orders without a customer email deliver normally without creating a customer invitation.
  - `revokeDeliveryReviewInvitations` revokes unused invitations when an order moves back from `DELIVERED`; re-delivery issues a fresh invitation and token, while already-reviewed orders are never re-invited.
  - `sendReviewInvitationEmail` sends one bilingual email with one `/review#token=...` CTA link listing all purchased plants and safely no-ops legacy `review-invitation:` / `review-batch:` job keys.
  - `submitGuestReview` locks the parent `Order` row first and `OrderReviewInvitation` second, inserts one `Review` and one `ReviewProduct` row per distinct product, and marks the invitation submitted.
  - `listProductReviews` (`apps/api/src/modules/reviews/public-review.service.ts`) and `listPublishedReviews` / `listAdminReviews` (`apps/api/src/modules/reviews/review.service.ts`) include both legacy `Review.productId` rows and `ReviewProduct` rows without duplicating reviews or double-counting ratings.

### Additive outdoor plant surcharges

- **Storage (`9s_outdoor_price_surcharges`):** `OrderItem.priceSurchargeQar` (`INTEGER NOT NULL DEFAULT 0`, `CHECK ("priceSurchargeQar" >= 0)`) records the per-unit surcharge. `OrderItem.unitPriceQar` always stores the effective unit price, and the original snapshot price is recoverable as `unitPriceQar - priceSurchargeQar`.
- **Calculation (`confirmPrices` in `apps/api/src/modules/orders/order.service.ts`):**
  - Example: base unit price `300` QAR + surcharge `80` QAR = `380` QAR per unit (`760` QAR for quantity `2`).
  - A surcharge of `0` is valid and confirms the starting price.
  - Correcting a confirmed surcharge before payment (e.g. `80` → `20`) recovers the base (`380 - 80 = 300`) and applies the new surcharge (`300 + 20 = 320`), never accumulating on top of the old surcharge.
  - `acceptEditedOrder` preserves unchanged lines and their surcharges, resets substituted outdoor lines to surcharge `0` (unconfirmed), and clears `priceConfirmationPending` when unconfirmed outdoor lines are removed.

### Delivery protection

- `updateOrderStatus` (`apps/api/src/modules/orders/order.service.ts`) enforces inside the row-locked transaction that an order cannot move to `DELIVERED` (including via the `completed` alias) if `order.priceConfirmationPending` is true or any `priceToConfirm` item has `priceConfirmedAt IS NULL`, returning HTTP `409` (`PRICE_CONFIRMATION_PENDING`) before any status update, review invitation, or sheet sync occurs.
- `AdminOrdersPage.tsx` and `OrderDeliveryAndSheet.tsx` disable the **Mark delivered** action with a bilingual explanation while outdoor surcharges remain pending, and display the `Base + Surcharge = Final` breakdown.

### Key files

- Migrations: `apps/api/database/postgresql/migrations/9r_order_level_reviews/migration.sql`, `apps/api/database/postgresql/migrations/9s_outdoor_price_surcharges/migration.sql`
- Review backend: `apps/api/src/modules/reviews/review-invitations.service.ts`, `review.service.ts`, `public-review.service.ts`, `review.schemas.ts`
- Order & surcharge backend: `apps/api/src/modules/orders/order.service.ts`, `order.schemas.ts`, `apps/api/src/lib/db-rows.ts`, `apps/api/src/lib/schema-check.ts`
- Frontend: `apps/web/src/features/reviews/ReviewSubmissionPage.tsx`, `ReviewSheet.tsx`, `ProductReviewsSection.tsx`, `apps/web/src/features/admin/OrderDeliveryAndSheet.tsx`, `AdminOrdersPage.tsx`, `AdminReviewsPage.tsx`
- Tests: `apps/api/tests/pg/review-invitations-postgresql.test.ts`, `reviews-product-stories-postgresql.test.ts`, `outdoor-pricing-postgresql.test.ts`, `apps/web/src/features/reviews/ReviewSubmissionPage.test.tsx`, `apps/web/src/features/admin/OrderDeliveryAndSheet.test.tsx`, `AdminOrdersPage.test.tsx`

### Verification

Run focused and full checks against disposable PostgreSQL (never apply production migrations or deploy without explicit approval):

```powershell
npm run test:pg -w @qleaves/api
npm test
npm run typecheck
npm run typecheck:tools -w @qleaves/api
npm run typecheck:e2e -w @qleaves/web
npm run build
```
