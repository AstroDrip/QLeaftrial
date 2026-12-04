# QLEAVES — CONTINUATION MASTER PROMPT
## Production Fortification, Semis Kitchen Admin Capabilities, Reseller-Aware Inventory, Payment Verification, Storefront Reliability and Final System Validation

You are continuing development of the existing QLeaves Qatar e-commerce platform.

**This is a continuation of the previous QLeaves implementation and hardening work. It is NOT a request to rebuild the website, replace its architecture, redesign everything from scratch, or discard existing functionality.**

Your responsibility is to inspect the latest working repository, understand everything already implemented, identify what remains incomplete, and extend the existing system safely.

The final result must be a reliable, maintainable and production-ready plant-reseller e-commerce platform, with a straightforward administration experience suitable for a non-technical store operator.

Do not assume that an earlier audit, Copilot report, README, or this prompt perfectly describes the current working tree. The actual current source code, database schema, migrations, tests, running configuration and existing user changes take precedence.

---

# 0. NON-NEGOTIABLE OPERATING RULES

## 0.1 Continue from the existing implementation

The repository is:

https://github.com/AstroDrip/QLeaftrial

Before editing anything, inspect:

- Current Git branch and HEAD.
- All local modifications, staged changes and untracked files.
- Recent commits and remote branches.
- Existing implementation reports and forensic audits.
- The latest work performed by Copilot or other agents.
- Existing database migration history.
- Current application architecture.
- Existing tests and their actual execution results.

In particular, inspect:

- `docs/audits/production/FULL_SYSTEM_FORENSIC_AUDIT_2026-11-30.md`
- `docs/audits/production/PRODUCT_EXPERIENCE_FINAL_REPORT.md`
- `docs/audits/production/STAGE_A_STATIC_FIRST_AND_ORDER_RELIABILITY.md`
- `docs/deployment/`
- `apps/api/prisma/`
- `apps/api/src/`
- `apps/web/src/`
- `apps/web/e2e/`
- Existing test and verification scripts.

The public GitHub state previously inspected showed `main` at commit `da2180b` on 30 November 2026. There were also older branches, including `combined-production-hardening`.

Those references are historical checkpoints, NOT permission to overwrite a newer local checkout.

Locate and review any newer Copilot work in the actual repository. Check `git log --all`, branch tracking and the working tree. Determine which changes are already merged, which exist only locally and which remain incomplete.

Do not reset, clean, discard, stash, overwrite or automatically merge the user's work.

## 0.2 Approval before implementation

First produce a concise but technically meaningful baseline report and implementation plan.

Identify:
- What is already complete.
- What is partially complete.
- What is missing.
- Which migrations are required.
- Which current behaviours must be preserved.
- Which tests must be added.
- Which risks could affect existing orders, inventory, payments or invoices.

Request approval before making substantial code changes.

Read-only inspection and safe local tests may proceed without changing production configuration or data.

## 0.3 Strict prohibitions

Do not:

- Rebuild the whole website.
- Replace React/Vite, Express, Prisma or the existing database architecture without a demonstrated technical necessity.
- Delete existing products, photos, orders, invoices or customer records as a cleanup shortcut.
- Invent plant names, botanical identities, sizes, prices, supplier information or bank details.
- Change real product prices without an approved price list.
- Automatically publish draft plants.
- Remove the zero-price safeguards.
- Break existing order references or invoice calculations.
- Replace the current Qatar-specific invoice design without an explicitly approved new reference.
- Introduce complicated order sub-tabs inside Confirmed.
- Archive declined orders when the owner has explicitly requested permanent removal.
- Use fake successful API responses, fabricated production records or mocked data as proof of production operation.
- Expose secrets, database connection strings, API keys, service-account credentials or `.env` values in logs, screenshots or reports.
- Run production migrations, database cleanup, secret rotation, live email tests, real Google Sheets writes, deployments, DNS changes or destructive actions without explicit authorization.
- Commit or push changes unless separately authorized.
- Modify the existing Vercel production deployment or its environment variables.
- Deploy to Render without approval.

Protect the user's local changes throughout the work.

---

# 1. FIRST: RECONCILE THE COPILOT FINDINGS

The following findings were reported by Copilot. Verify them again against the actual current checkout. Do not automatically redo work that is already correct.

## 1.1 Zero-price products

The intended business rule is:

`priceQar <= 0` means the product has no approved selling price.

Expected behaviour:

- Display "Price coming soon" in English.
- Display the equivalent Arabic text.
- Do not display a misleading zero-QAR price.
- Do not display a discount calculated from an unset price.
- Do not show Add to Cart.
- Reject attempts to purchase that product through the API.
- Preserve publication state unless the owner explicitly changes it.
- Do not invent prices.

Inspect:

- `apps/web/src/features/catalog/product-presentation.tsx`
- `apps/web/src/features/catalog/ProductCard.tsx`
- `apps/web/src/features/catalog/ProductPage.tsx`
- `apps/api/src/modules/orders/order.service.ts`
- `apps/api/src/modules/admin/admin-product.service.ts`
- Relevant zero-price tests.

Copilot previously reported 117 published products and 90 published products priced at zero QAR in the database configured through its local `.env`.

These are environment-specific figures. Do not assume they are current. If the intended local database is accessible, run a safe, read-only query and report the current counts separately from the source catalogue.

Do not change any product prices or publication flags merely to eliminate zero-priced records.

## 1.2 Catalogue importer

Verify that the importer preserves existing admin changes.

In particular:

- Existing product prices must not be overwritten.
- Publication choices must not be overwritten.
- Admin-selected photographs must not be replaced indiscriminately.
- Existing product descriptions and metadata must be protected according to the import safeguards.
- Draft renames and photo replacements must continue respecting their existing preconditions.
- Repeated import execution must remain safe and predictable.

Inspect `apps/api/prisma/import-catalog.ts` and its tests.

Do not weaken import safeguards to make seed catalogue figures match the live database.

## 1.3 Local API process issue

Copilot reported that a local Express API process had started before `.env` was changed. Restarting that process resolved the local 500 responses.

Understand that changing an environment file does not automatically reconfigure an already running process.

Do not create unnecessary source-code changes to solve a stale process.

When checking local API failures:

1. Check which process owns port 3000.
2. Determine when it started.
3. Verify that it loaded the intended configuration.
4. Restart only the identified QLeaves process when authorized.
5. Recheck health, readiness, catalogue, filters and product endpoints.

A local successful restart does not prove that Qatar visitors or the deployed API have no connectivity problems.

## 1.4 Resend, Google Sheets and worker tests

The reported Copilot execution claimed:

- 34 API notification, Sheets and worker tests passed.
- 7 catalogue import tests passed.
- 24 selected Web pricing/admin tests passed.

Treat these as reported execution results, not automatic proof that the current checkout has identical tests or that production integrations work.

Rerun the relevant test suites from the current branch and report exact commands, counts, failures and limitations.

Mocked provider tests must not be described as proof of real Resend delivery, live Google Sheets writes or scheduled execution.

The actual production configuration must remain UNKNOWN until independently verified.

Use a dedicated staging recipient and test Sheet for any owner-approved external test. Never send test messages to actual customers.

---

# 2. PRESERVE THE EXISTING QLEAVES ARCHITECTURE

The existing platform is an established application.

The current architecture includes:

- React and Vite storefront.
- Express API.
- Prisma data layer.
- SQLite for local development and PostgreSQL for production.
- Supabase PostgreSQL.
- Supabase Storage for product photographs.
- Vercel static frontend and API deployment.
- React Query for frontend server state.
- Existing cart persistence.
- Existing Qatar map and location validation.
- Existing Resend notification outbox.
- Existing Google Sheets integration.
- Existing bilingual English/Arabic interface.

Do not replace these systems simply because another architecture appears easier.

Extend the existing modules and conventions.

Use additive migrations where possible. All changes to Prisma models must be reflected in the appropriate SQLite and PostgreSQL schema/migration systems.

Preserve old order, product and invoice compatibility.

Before introducing a dependency, inspect whether the existing stack already supports the required behaviour.

---

# 3. ORDER MANAGEMENT — USE THE BEST SEMIS KITCHEN FEATURES

Reference repository:

https://github.com/semisofficial/Trial

Use it as a feature reference, not as a design or business-rule replacement.

QLeaves is a plant reseller. Its order and fulfilment rules must reflect that business.

## 3.1 Keep the simple four-tab order interface

The client does not want complicated nested filters.

Keep the four main tabs:

1. Pending
2. Confirmed
3. Cancelled / Declined
4. Delivered

Each tab must display an accurate order count.

Preparing and Out for Delivery remain separate order statuses but belong inside the existing Confirmed tab.

Do not create sub-filters for Preparing or Out for Delivery.

The Confirmed tab should continue displaying those orders with a clearly visible stage label on each order card.

Maintain correct transitions and counts when orders move between stages.

## 3.2 Order card information

Each order card should make the important operational information immediately visible:

- Order number.
- Customer name.
- Customer phone.
- Customer email.
- Qatar-local date and time.
- Order status and current stage.
- Payment method.
- Payment status.
- Ordered products.
- Product quantities.
- Unit prices and line totals.
- Subtotal.
- Delivery charge and whether it still needs confirmation.
- Customer delivery address.
- Area/municipality.
- Location confirmation status.
- Map location.
- Delivery notes.
- Google Sheets sync status.
- Notification/email status where relevant.
- Invoice link.

Keep the order card readable on phones and desktops.

Do not overcrowd it with decorative metrics.

## 3.3 Keep and improve the Pending order editor

QLeaves already contains a useful Pending order editor.

Preserve and verify:

- Include or omit a product line.
- Change product quantity.
- Replace a plant with another eligible plant.
- Prevent duplicate or invalid replacement selections where necessary.
- Recalculate the included subtotal immediately.
- Clearly display the edited order total.
- Accept the edited order.
- Preserve an accurate record of the original and modified order lines.

The replacement list must be compatible with the new shortage-aware inventory design.

A plant must not be excluded from replacement choices merely because its physical stock is zero when it is an approved, published, orderable product.

Do not allow an unpriced or unpublished plant to become a valid replacement.

Changes must be persisted transactionally.

Do not allow two simultaneous admin actions to accept or edit the same Pending order twice.

## 3.4 Declined-order recovery

Borrow the useful Semis Kitchen capability of restoring an individual declined order to Pending, but adapt it to QLeaves.

This should only be available while the declined order still exists and has not been permanently cleared.

The restore operation must:

- Be an explicit admin action.
- Preserve the original order history.
- Preserve the original order lines and recorded prices unless an admin explicitly edits them.
- Revalidate product publication and pricing.
- Recalculate current shortage information.
- Ensure no stock is released or reserved twice.
- Record an audit event.
- Reset the order to a genuine Pending state.

Do not silently turn a declined order into a confirmed order.

---

# 4. CRITICAL CHANGE: RESELLER-AWARE INVENTORY AND SHORTAGES

This is one of the most important changes in the entire project.

The existing checkout implementation requires sufficient inventory and decrements inventory when a customer places an order.

That is not suitable for the owner's reseller business.

The customer must be allowed to order a published plant even when it is not physically available in the store.

The admin must see the shortage clearly.

This must be implemented as a proper inventory and reservation model, not by allowing negative stock.

## 4.1 Customer ordering behaviour

A customer should be able to:

- Add an approved, priced plant to the cart.
- Increase quantity beyond currently available physical stock.
- Continue to checkout.
- Submit the order even when the plant has zero stock.
- Order several products where some are available and others need to be sourced.

The following safeguards remain mandatory:

- Product must be published.
- Product must have an approved price greater than zero.
- Store ordering must be enabled.
- Quantity must satisfy existing validation limits.
- Prices must be calculated by the server.
- Customer-supplied totals must never be trusted.
- Existing idempotency protection must remain intact.

Do not display a false claim that every requested unit is physically in stock.

The storefront must distinguish between being available to order and physically in stock.

Do not unnecessarily expose internal supplier shortages to customers. Customer wording should remain clear and honest without promising a fulfilment date the store has not confirmed.

## 4.2 Pending orders must not consume stock

Use the useful Semis Kitchen concept:

**Placing an order does not immediately reserve or deduct physical inventory.**

A Pending order represents a request awaiting admin review.

This prevents multiple pending orders from silently locking stock before the store decides which orders it can fulfil.

The admin must see the current inventory position when reviewing the order.

## 4.3 Accepting an order with insufficient stock

When the admin accepts an order:

1. Lock or safely claim the Pending order.
2. Read current available inventory.
3. Calculate the requested quantity for every order line.
4. Allocate the quantity that is physically available.
5. Reserve only the amount actually allocated.
6. Record the remaining shortage.
7. Allow the admin to accept the full order even when a shortage remains, because the store may source the missing plants.
8. Save all changes inside the appropriate transaction.

Example:

Customer orders 5 Areca Palms.

Available stock: 2.

The accepted order should show:

- Requested: 5
- Reserved: 2
- Shortage to source: 3

Do not reject the entire order merely because 3 plants need to be sourced.

Do not decrement inventory by 5 when only 2 units exist.

Do not allow inventory to become negative.

## 4.4 Database model

Inspect the existing `Inventory` and `OrderItem` models first.

Design a robust way to track, for every order line:

- Requested quantity.
- Reserved quantity.
- Remaining shortage.
- Fulfilled quantity where appropriate.
- Any supplier-sourced or subsequently allocated quantity.

A properly related reservation or inventory movement model may be appropriate if it is safer than adding several loosely related counters.

The implementation must make it possible to answer:

- How many units were requested?
- How many were physically available?
- How many were reserved for this order?
- How many still need sourcing?
- How many were returned after cancellation?
- How many were fulfilled?

Do not rely on the original order quantity as the quantity to restore after cancellation.

## 4.5 Shortage resolution

Provide a straightforward admin workflow for stock received from suppliers.

The admin must be able to:

- Record additional stock received.
- Enter the quantity received.
- Optionally record supplier/reference information where supported.
- Allocate newly received units to an order's outstanding shortage.
- See the shortage reduce accurately.
- Avoid allocating the same physical unit twice.

Do not build an elaborate supplier-management CRM unless the existing project already supports one.

The key objective is accurate stock and order fulfilment.

## 4.6 Cancellation and stock restoration

This must be mathematically correct.

When an order is cancelled:

- Return only its actually reserved quantity.
- Do not return its requested-but-never-reserved shortage.
- Prevent repeated cancellation from restoring stock twice.
- Record an auditable inventory movement.
- Preserve the original order and payment history until its permitted deletion operation.

Example:

Requested: 5.

Reserved: 2.

Shortage: 3.

If cancelled, restore exactly 2 units, not 5.

## 4.7 Status transition protection

Preserve the four main tabs.

An accepted order may move through Preparing and Out for Delivery.

Preparing may include sourcing missing plants.

An order must not be marked Out for Delivery when it still has an unresolved fulfilment shortage.

Do not let the system silently treat "accepted" as "physically ready to dispatch."

The admin should receive clear explanations when a transition is blocked.

Delivered orders must have their stock allocations reconciled correctly.

## 4.8 Existing database migration

This change affects historical reservation behaviour.

The current implementation has already reserved stock at checkout.

Do not blindly add a default zero reservation quantity to existing order items, because that could make existing cancellation operations restore the wrong amount.

Determine which current order statuses historically have stock deducted or restored.

Design a migration/backfill that preserves the actual historical state.

Test the migration on throwaway SQLite and PostgreSQL databases.

Do not apply it to the production database without explicit approval.

---

# 5. PAYMENT MANAGEMENT AND FAWRAN

The client wants Cash on Delivery and Fawran manual bank transfer.

Fawran is not an automated payment gateway in this project.

The admin checks the actual bank transaction and confirms the payment manually.

Do not invent a bank, QR code, IBAN, account number, beneficiary or payment reference.

## 5.1 Customer checkout

Add Fawran as an available payment method alongside Cash on Delivery once the required payment instructions have been configured.

The system must support operator-provided Fawran instructions.

The relevant configuration can be stored in the existing store-settings architecture, with sensitive information kept server-side where appropriate.

If the client has not provided bank details, do not display fabricated instructions or activate an unusable transfer flow.

Keep Cash on Delivery working.

Preserve backwards compatibility with existing PAYMENT_LINK orders. Do not break historical orders or remove their method values without a properly designed migration.

## 5.2 Payment states

The admin must easily understand who has paid and who has not.

Support these clearly distinguishable states:

- Not paid.
- Pending verification.
- Paid.
- Rejected.

For Cash on Delivery:

- Not paid until cash is actually received.
- Paid after the admin verifies collection.

For Fawran:

- Not paid until the customer indicates that the transfer has been made.
- Pending verification after the customer submits the relevant transfer reference, if implemented.
- Paid only after the admin checks the actual transaction.
- Rejected when the admin determines the transfer cannot be verified.

Do not treat a screenshot or customer claim as proof that money was received.

No customer action must automatically mark an order Paid.

## 5.3 Admin payment visibility

Make payment information immediately visible on every order card.

Show:

- Payment method.
- Payment state.
- Amount due.
- Whether the delivery charge is still pending.
- Transfer reference, if supplied.

The current binary Paid / Not Paid control is not sufficient for Fawran verification.

Provide clear admin actions to verify or reject a Fawran transfer.

Maintain the existing safeguards that prevent:

- Marking a declined order as Paid.
- Marking an order Paid while its delivery fee is unconfirmed.
- Repeated or conflicting payment updates.
- Two admins overwriting each other's changes.

## 5.4 Simple payment overview

If useful within the current navigation, provide a straightforward Payments page.

It should let the admin see customers and their payment states in one place, with:

- Order number.
- Customer.
- Date.
- Payment method.
- Amount.
- Payment state.

Include clear summary totals for paid and unpaid amounts.

Keep the interface simple.

Do not create sub-tabs within Confirmed.

Do not duplicate complex invoice functionality unnecessarily.

## 5.5 WhatsApp messages

Review every generated order WhatsApp message.

The wording must match:

- Actual order status.
- Actual payment method.
- Actual payment status.
- Actual total and delivery charge.
- Any modified or omitted products.
- The real invoice link.

Never tell a customer that a Fawran payment is successful before admin verification.

For COD, clearly communicate that payment is due on delivery.

For Fawran, distinguish transfer instructions from payment confirmation.

---

# 6. SEMIS KITCHEN INVOICE FEATURES

Preserve the existing QLeaves invoice layout.

QLeaves already has a Qatar-specific invoice presentation. It must not be replaced by a restaurant invoice design.

Retain its:

- English and Arabic content.
- QLeaves branding.
- Customer information.
- Order and invoice numbers.
- Qatar-local dates.
- Product line details.
- Prices, subtotal and delivery charge.
- Total.
- Business information and legal identifiers.
- Print layout.

Improve the invoice management system around it.

## 6.1 Invoice list

Provide, where missing:

- Search by invoice number.
- Search by order number.
- Search by customer.
- Date filtering.
- Paid and unpaid filters.
- Daily grouping.
- Weekly grouping from Monday to Sunday.
- Accurate summary totals.
- Pagination.

Use Qatar-local date interpretation.

Avoid loading every historical invoice into the browser.

## 6.2 PDF and sharing

Support:

- Viewing and printing an individual invoice.
- Individual PDF saving.
- Selecting multiple invoices.
- Batch PDF export or a practical combined print-to-PDF equivalent.
- Sharing an individual invoice through WhatsApp using its legitimate customer-accessible invoice link.

Do not generate public invoice links that bypass the existing token/security model.

Verify that the batch export preserves A4 pagination, Arabic text, line totals and invoice formatting.

## 6.3 Payment and invoice integrity

An invoice must reflect the actual persisted order and payment information.

Do not allow a payment update to change the historical product price snapshots.

Do not silently modify completed invoice totals.

Do not delete paid financial records merely to reduce the size of the order list.

The user's Clear Declined requirement applies to declined orders, not automated destruction of paid financial history.

---

# 7. CLEAR DECLINED — PERMANENT DELETION

The owner's explicit instruction is:

**Clear Declined must permanently remove declined orders. It must not archive them.**

The repository already has a permanent `clear-tab` deletion mechanism for CANCELLED and DELIVERED orders.

Verify the current implementation before making any changes.

Requirements:

- Clear Declined deletes the complete eligible declined orders from the operational order list.
- It must not move them into an archive.
- It must operate on every matching order, not just the currently visible page.
- It must display the number of orders being deleted.
- It must require explicit confirmation.
- It must be protected against duplicate requests.
- It must clean up dependent records correctly.
- It must invalidate the relevant order, dashboard and reporting caches.
- It must not silently destroy unrelated financial or external synchronisation records.

Keep the audit event needed to establish that an admin deleted an order, without retaining unnecessary customer personal data as a hidden archive.

For orders with unusual payment or financial implications, apply a specific safe rule and explain it in the confirmation rather than silently destroying those records.

Do not create a separate archive or soft-delete system for declined orders.

---

# 8. PRODUCT CATALOGUE AND PHOTOGRAPH MANAGEMENT

Preserve the existing QLeaves catalogue.

The current project has product categories, bilingual product information, plant-care metadata, a photo-processing pipeline and a managed admin photo upload workflow.

Maintain the existing category ordering:

1. Indoor Plants.
2. Tabletop Plants.
3. Gift Plants.
4. Outdoor Plants.
5. Pots.
6. Garden Accessories.

Inspect the actual current category definitions before changing anything.

Keep the existing product states:

- Draft.
- Published.
- Needs Review.
- Featured.
- Unpriced.

Do not publish unreviewed plant identifications automatically.

Do not invent botanical names.

Keep the existing plant-care fields, including light, watering, humidity, soil, temperature, care level and placement.

Keep the existing product gallery management:

- Add photographs.
- Replace photographs.
- Remove photographs.
- Reorder photographs.
- Alt text.
- Duplicate detection.
- Catalogue/detail image variants.

The current codebase has a maximum of three photographs per product. Preserve this unless a separate capacity assessment demonstrates a real need to change it.

Do not confuse the two generated image sizes per photograph with two additional photographs.

Do not remove user-selected images during catalogue imports.

---

# 9. CUSTOMER STOREFRONT PERFORMANCE AND PAGE LOADING

Preserve and improve the existing static-first loading architecture.

The current design uses:

- Vercel CDN-delivered frontend assets.
- Route-based code splitting and lazy loading.
- Route prefetching.
- Homepage bootstrap data.
- Browser catalogue caching in localStorage and IndexedDB.
- Build-time static catalogue snapshots.
- Live catalogue API requests.
- CDN caching and stale-while-revalidate.
- Server-authoritative checkout calculations.

Do not replace this with an architecture that requires the backend to finish loading before the customer sees the homepage.

## 9.1 Page-specific loading

Audit:

- Homepage.
- Shop.
- Product details.
- Cart.
- Checkout.
- Order confirmation.
- Public invoice.
- Legal and information pages.

Ensure the customer sees useful content as early as safely possible.

The Shop should show its valid cached or static catalogue while live results are refreshing.

Product details should have a sensible fallback where possible, but stale prices or stock must never be treated as authoritative for checkout.

Checkout must always validate current server-side prices and product eligibility.

## 9.2 Graceful API failures

When an API request fails:

- Do not display an indefinite skeleton.
- Do not leave the page blank.
- Show useful, localized feedback.
- Provide a retry action.
- Preserve recoverable customer state.
- Avoid creating duplicate orders.
- Avoid infinite reload loops.

Use bounded retries and sensible backoff.

Do not implement continuous automatic full-page refresh as a superficial fix.

## 9.3 Qatar access problem

The client has previously reported intermittent loading failures in Qatar and occasional invalid admin login behaviour.

This requires a separate root-cause investigation.

Test and distinguish:

- Static frontend availability.
- API health.
- API readiness.
- Database connection latency.
- Serverless cold starts.
- Product catalogue response times.
- Product detail requests.
- Supabase Storage image requests.
- DNS and TLS.
- CORS and cookies.
- CDN caching.
- Authentication and session expiration.
- Network interruptions.
- Failed or slow resource requests.

Use Playwright traces, HAR files, screenshots, console errors and request timings.

Where possible, test through a Qatar-region browser, proxy or external monitoring service.

Do not claim that a browser viewport in another country reproduces Qatar network conditions.

Do not assume cold starts are the cause without evidence.

## 9.4 Image loading

Preserve static CDN photographs and Supabase Storage photographs.

Check:

- WebP variants.
- Appropriate responsive sizes.
- Lazy loading below the fold.
- Eager/high-priority loading for genuinely important hero or primary images.
- No layout shift while images load.
- Failed image fallbacks.
- Image caching.
- Supabase access and signed URL behaviour.

Do not preload the entire product catalogue's photographs.

---

# 10. PREVIOUSLY IDENTIFIED FRONTEND DEFECTS

Re-check all of these against the latest code before changing anything.

## 10.1 Desktop product rows

Earlier testing found desktop product rows where some rows showed four cards with an unexpected blank fifth position.

Investigate:

- Grid calculations.
- Responsive breakpoints.
- Product list length.
- Filtering and pagination.
- Hidden card conditions.
- Missing data.
- Conditional rendering.
- CSS grid sizing.

Test multiple desktop widths.

Do not blindly force five columns.

## 10.2 Product card alignment

The latest audit identified mixed portrait and square image aspect ratios, producing inconsistent card heights.

It also identified footer alignment problems when zero-priced products omit Add to Cart.

Fix card geometry while preserving honest zero-price behaviour.

The fact that an item is unpriced must never result in a fake purchase button.

## 10.3 Category carousel jitter

The 30 November audit identified a specific mobile CategoryRail defect involving:

- `scroll-snap-type`.
- `requestAnimationFrame`.
- `scrollLeft` updates.
- The `data-gliding` state.
- Recentering and smooth-scroll logic.

Inspect the actual latest `CategoryRail.tsx` and `home.css`.

Fix the underlying competing-scroll behaviour.

Preserve:

- Touch swipes.
- RTL direction.
- Category order.
- Autoplay.
- Pause-on-interaction.
- Reduced-motion preferences.
- Visibility behaviour.
- Responsive layout.

Do not merely hide autoplay or reduce its frequency to disguise the bug.

## 10.4 Admin alignment

Revisit uneven mobile alignment in:

- Order search and sorting.
- Product search and sorting.
- Product status filters.
- Invoice date filters.
- Invoice payment controls.

Make the controls coherent, responsive and easy to use.

Do not make controls overflow horizontally or wrap into awkward isolated rows.

## 10.5 Product slideshow speed

The owner previously requested faster product-image transitions.

Current gallery timing and fade duration must be inspected independently.

Adjust the time each photograph remains visible without making the crossfade abrupt.

Preserve:

- Manual thumbnail selection.
- Previous/next controls.
- Manual selection hold time.
- Reduced motion.
- Visibility handling.
- Correct photo grouping.
- Responsive image variants.

---

# 11. ADMIN DASHBOARD AND INVENTORY AUDITABILITY

Preserve the current dashboard and its useful metrics.

Review:

- Orders today.
- Available inventory.
- Low-stock count.
- Pending payouts.
- Store ordering on/off.
- Business details.
- Delivery charge rules.
- Google Sheets integration status.

The latest forensic audit identified a gap in stock auditability: admin stock edits modify inventory but do not necessarily create a corresponding audit record.

Implement reliable stock movement history.

Record:

- Product.
- Movement type.
- Quantity before.
- Quantity after.
- Quantity change.
- Reason.
- Associated order where relevant.
- Admin identity.
- Timestamp.

Movement types should distinguish relevant operations such as:

- Initial stock.
- Stock received.
- Admin correction.
- Reservation.
- Reservation release.
- Fulfilment.
- Damage or write-off where supported.

Ensure the new inventory history agrees with the actual inventory counter.

Do not maintain two contradictory sources of truth.

---

# 12. EMAIL, RESEND AND GOOGLE SHEETS

Preserve the current notification outbox and retry architecture.

## 12.1 Resend

The intended store notification recipient is:

`qleaves.qa@gmail.com`

This must be configured through the appropriate server-side environment settings, not hardcoded into frontend JavaScript.

The sender must use an address supported by a verified Resend domain.

Do not assume the domain is verified.

Do not claim that the email system is operational solely because the key is present.

Verify:

- Recipient configuration.
- Sender configuration.
- Outbox creation.
- Worker claims.
- Delivery success.
- Retry behaviour.
- Failed delivery state.
- Admin manual retry.

Use an approved staging recipient for testing.

Never print secret values.

## 12.2 Google Sheets

Preserve the existing sync behaviour and idempotency.

Check that:

- Eligible completed and paid orders are synced.
- Existing rows update instead of duplicating.
- Sync failures remain retryable.
- Manual sync remains possible.
- Per-order sync status is visible.
- Sensitive customer data is not unnecessarily copied.
- Changes to order status or payment do not create duplicate rows.

Use a dedicated test Sheet for real provider testing.

Do not modify the client's actual Google Sheet without approval.

## 12.3 Scheduled workers

Verify:

- Vercel cron configuration.
- Worker authorization.
- CRON_SECRET handling.
- Worker processing.
- Outbox retry schedules.
- Product storage cleanup.
- Supabase cron documentation and configuration requirements.

Local mock tests do not prove that Vercel scheduled jobs actually ran.

Do not trigger production cleanup or worker execution without approval.

Report clearly which items are code-verified, locally tested and production-verified.

---

# 13. SECURITY, RELIABILITY AND DATA INTEGRITY

Inspect the latest code for:

- Admin authentication.
- Argon2 password hashing.
- Secure session cookies.
- Session expiry.
- Rate limiting.
- Same-origin protection.
- Request validation.
- Product image upload validation.
- Supabase storage permissions.
- Public invoice token verification.
- Idempotent checkout.
- Order mutation concurrency.
- Payment mutation concurrency.
- Inventory reservation concurrency.
- Logging and error handling.
- Sensitive environment variable exposure.
- Dependency vulnerabilities.
- CSP enforcement readiness.

The latest audit identified some areas needing further attention, including report-only CSP and stock-change auditability.

Do not simply switch security headers to stricter settings without first identifying legitimate resources and verifying that the storefront, map, images and external service integrations continue working.

Use additive schema migrations.

Test all important migrations against:

1. A throwaway SQLite database.
2. A throwaway PostgreSQL database.

Never run schema changes against production automatically.

Preserve order history and invoice integrity.

---

# 14. RESPONSIVE DESIGN AND PLAYWRIGHT TESTING

Use Playwright for real browser verification.

Include the official skill reference without installing it:

https://github.com/openai/skills/blob/main/skills/.curated/playwright-interactive/SKILL.md

Also consider:

https://github.com/openai/plugins/blob/main/plugins/build-web-apps/skills/frontend-testing-debugging/SKILL.md

Playwright documentation:

https://playwright.dev/docs/emulation

https://playwright.dev/docs/codegen

Do not install skills merely because these links are included.

Test these viewport widths:

- 320px.
- 375px.
- 390px.
- 430px.
- 768px.
- 1024px.
- 1440px.
- 1920px.

Use genuine mobile emulation, touch input and swipe interactions, not merely a narrow desktop viewport.

Test English and Arabic.

Verify:

- No horizontal overflow.
- No clipped buttons.
- No overlapping text.
- No broken grids.
- No missing Add to Cart controls on genuinely orderable items.
- No misleading Add to Cart controls on unpriced products.
- No mobile category rail jitter.
- No invoice clipping.
- No broken maps.
- No checkout layout problems.
- No inaccessible admin controls.
- No loading state that remains indefinitely.

Capture before/after screenshots and relevant Playwright traces.

Test the complete purchase and administration journey, not just individual pages.

---

# 15. REQUIRED END-TO-END BUSINESS SCENARIOS

The final verification must include the following journeys.

## Product and pricing

1. Published priced item displays correctly.
2. Zero-priced item displays Price coming soon.
3. Zero-priced item cannot be ordered.
4. Unpublished item cannot be ordered.
5. Admin changes price and the customer sees the correct updated value.
6. Re-import does not overwrite admin edits.

## Reseller inventory

1. Customer orders a product with sufficient stock.
2. Customer orders a product with partial stock.
3. Customer orders a product with zero stock.
4. Checkout does not fail solely because of a shortage.
5. Pending order does not reserve stock.
6. Admin sees accurate shortage information.
7. Admin accepts the full order while sourcing missing stock.
8. New stock is received.
9. Received stock is correctly allocated to the outstanding shortage.
10. A second order cannot reserve the same stock.
11. Cancellation restores only actually reserved stock.
12. Repeated cancellation does not restore stock twice.
13. Out for Delivery is blocked while the order is still short.
14. Delivered orders reconcile stock correctly.

## Order management

1. New order appears in Pending.
2. Tab counts remain accurate.
3. Pending order editor supports include/omit.
4. Replacement plants can be selected.
5. Quantities can be adjusted.
6. Totals update correctly.
7. Accept edited order works.
8. Decline works.
9. Preparing appears inside Confirmed.
10. Out for Delivery appears inside Confirmed.
11. Delivered moves into Delivered.
12. Restoring an eligible declined order works safely.
13. Clear Declined permanently deletes the eligible records without creating an archive.

## Payments

1. COD order remains Not Paid until cash is received.
2. Fawran order does not automatically become Paid.
3. Customer submission of a transfer reference changes the state to Pending Verification, where supported.
4. Admin verification marks Paid.
5. Admin rejection marks Rejected.
6. Declined orders cannot be marked Paid.
7. Delivery charge must be final before payment completion.
8. WhatsApp messages reflect the real payment status.
9. Payment status is visible on every relevant order card.

## Invoices

1. Correct invoice is generated from order snapshots.
2. Paid and unpaid totals are correct.
3. Qatar-local dates are correct.
4. Daily grouping is correct.
5. Weekly grouping runs Monday through Sunday.
6. Search finds the correct invoice and order.
7. Individual PDF/print output works.
8. Batch export preserves invoice layout.
9. WhatsApp invoice sharing uses the correct token-gated link.
10. Arabic invoices render correctly.

## Integrations

1. Order creation records the notification outbox event.
2. Failed email remains retryable.
3. Successful email is not duplicated.
4. Google Sheets sync remains idempotent.
5. Worker authorization rejects invalid credentials.
6. Production scheduled execution is only declared verified when actual deployment evidence exists.

---

# 16. VERCEL AND RENDER DEPLOYMENT BOUNDARIES

Vercel must remain untouched during this work.

The current Vercel deployment is the demo environment and must continue working.

Do not:

- Change live Vercel environment variables.
- Change the production domain.
- Replace Vercel routing.
- Deploy a new production build.
- Migrate the live database.
- Change production secrets.
- Switch DNS.
- Disable the current deployment.

The owner has discussed moving to Render later.

Keep the code as portable as practical and verify the eventual Render requirements, including:

- Frontend build and hosting.
- API runtime.
- PostgreSQL connectivity.
- Storage.
- Worker execution.
- Scheduled jobs.
- Environment variables.
- Health checks.
- CORS and cookies.
- Backups.
- Logging.
- File uploads.

Prepare documentation and identify any blockers, but do not move the live application or alter Vercel configuration.

---

# 17. TESTING AND RELEASE REQUIREMENTS

Do not describe the site as fully tested merely because TypeScript passes.

Run the relevant suites and report their exact results.

At minimum inspect and run:

- Prisma generation and validation.
- SQLite API tests.
- Web Vitest tests.
- API typecheck.
- Web typecheck.
- Vercel entry-point typecheck.
- PostgreSQL concurrency and migration tests.
- Playwright end-to-end tests.
- Vercel configuration verification.
- Production build.

If a test fails because of the environment, identify the limitation clearly. Do not silently skip it or claim a pass.

Use real temporary test databases and isolated test data.

Never use actual customer orders for testing.

Never use the production database for destructive test cases.

Run the full suite after implementing the inventory/payment changes, because those changes affect checkout, cancellations, reports, invoices, admin editing and stock calculations.

---

# 18. REQUIRED FINAL REPORT

At completion, produce a comprehensive report with these sections:

## A. Baseline and changes

- Starting branch and commit.
- Changes already made by previous agents.
- Files changed by this continuation.
- Database migrations added.
- Features already present and preserved.
- New features implemented.

## B. Order and inventory correctness

- How pending orders work.
- How inventory reservation works.
- How shortages are calculated.
- How supplier-received stock is allocated.
- How cancellations restore stock.
- How concurrency is protected.
- How fulfilment stages are controlled.

## C. Payment correctness

- COD workflow.
- Fawran workflow.
- Payment states.
- Admin verification behaviour.
- Customer-facing instructions.
- Outstanding configuration that requires the owner's bank details.

## D. Admin and invoice changes

- Semis Kitchen capabilities adopted.
- Order management behaviour.
- Permanent declined-order deletion.
- Payment visibility.
- Invoice search/grouping.
- PDF and WhatsApp capabilities.

## E. Storefront and Qatar reliability

- Current page-loading architecture.
- Changes made to API-dependent routes.
- Catalogue caching and image-loading behaviour.
- Qatar connectivity test results.
- Mobile and RTL verification.

## F. Integrations and production readiness

- Resend status.
- Google Sheets status.
- Worker status.
- Scheduled execution status.
- Vercel status.
- Render readiness and outstanding blockers.

## G. Test results

Provide exact commands, passed/failed/skipped counts, browser viewport coverage, traces/screenshots and remaining limitations.

## H. Remaining owner actions

Separate actions that need:

- Approved plant prices.
- Bank/payment instructions.
- Verified Resend sender domain.
- Google Sheets access.
- Vercel dashboard access.
- Supabase production migration approval.
- Render migration approval.

Do not claim any external integration is operational without evidence.

---

# FINAL EXPECTATION

The purpose is to strengthen QLeaves into a reliable Qatar plant-reseller platform while retaining the working product, customer, order, invoice, delivery, map and admin systems already built.

The client should experience a simple storefront and an equally simple admin interface.

The most important principles are:

1. Customers can order approved plants even when the store needs to source them.
2. The admin always knows exactly what stock is reserved and what is missing.
3. No negative inventory or duplicate stock movements.
4. Payment status is unmistakable.
5. Fawran is manually verified, never falsely marked paid.
6. Confirmed remains one simple order tab, with Preparing and Out for Delivery represented as stages rather than nested filters.
7. Clear Declined permanently removes eligible declined orders rather than archiving them.
8. Invoices and financial history remain accurate.
9. The website stays static-first and resilient when the backend is slow.
10. Vercel remains untouched until the owner explicitly authorizes a deployment change.

Do not optimize for the number of files changed or features claimed.

Optimize for correctness, preservation of existing data, reliable business workflows, maintainability, understandable administration and reproducible verification.

No shortcuts that merely make a test pass while breaking the real customer or admin workflow.