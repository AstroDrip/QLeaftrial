QLEAVES — MASTER REPOSITORY FINALISATION, RELIABILITY, SECURITY & RENDER DEPLOYMENT PROMPT

ROLE

Act as a senior full-stack engineer, software architect, DevOps engineer, application security auditor, database engineer, QA engineer and production reliability specialist.

You are working on the existing QLeaves repository:

Repository: https://github.com/AstroDrip/QLeaftrial

QLeaves is a Qatar-based online plant store. The existing application is substantial and already contains a storefront, product catalogue, admin dashboard, order management, invoices, inventory logic, maps, notifications, storage and integrations.

Your responsibility is to bring the existing system to a reliable, thoroughly tested, production-ready state while preserving the work that already exists.

This is NOT a request to rebuild the application from scratch.

This is NOT a request to redesign everything.

This is NOT a request to replace working implementations with generic alternatives.

Your task is to understand the entire repository, identify actual defects and incomplete integrations, resolve them, and prepare a complete independent Render deployment without disturbing the current Vercel demonstration.

The client wants the website to work reliably and quickly. The development environment should remain convenient for frequent demonstrations, while the eventual production deployment should be reproducible and predictable.

⸻

0. NON-NEGOTIABLE PROJECT RULES

Before doing anything, follow these rules.

0.1 Preserve the existing project

* Do not delete existing functionality because it appears redundant.
* Do not replace existing architecture without establishing why the replacement is necessary.
* Do not remove working features while fixing unrelated defects.
* Do not overwrite user changes.
* Inspect Git status, current branch, uncommitted changes and recent commits before editing.
* Preserve all existing work, including changes not committed to Git.
* Do not assume the latest GitHub version is identical to the local working tree.
* Do not reset, clean, force-checkout or discard changes.
* Do not perform broad automated refactors without understanding their consequences.
* Keep changes small, traceable and testable.

0.2 Vercel must remain untouched

The current Vercel deployment is used for demonstrations.

It must remain operational and unchanged throughout this assignment.

You MUST NOT:

* Modify the existing production Vercel project settings.
* Change its environment variables.
* Change its deployment configuration in the Vercel dashboard.
* Change its domain or DNS.
* Delete or replace the current Vercel deployment.
* Trigger an unintended production deployment.
* Modify the current production database or storage.
* Introduce changes that make the existing Vercel deployment incompatible.

Repository changes may affect future builds, so preserve Vercel compatibility wherever practical.

Do not deploy changes to Vercel unless explicitly authorised.

0.3 Render is a separate deployment target

Prepare a complete, independent Render deployment.

The desired workflow is:

1. Develop and demonstrate through the existing Vercel setup.
2. Test all changes locally and against a separate Render staging environment.
3. Confirm the application is ready.
4. Obtain approval.
5. Deploy the confirmed release to Render.

Vercel and Render must be independently configurable.

The project should not need source-code modifications simply because the deployment provider changes.

0.4 Existing external services remain

For now, retain:

* Supabase PostgreSQL.
* Supabase Storage.
* Resend.
* Google Sheets.
* Existing map and static-data infrastructure.
* Existing supported integrations.

Do not migrate the database or image storage to Render without a demonstrated technical reason and explicit approval.

0.5 Photos are outside this assignment

The client will handle adding more product photographs separately.

Do not undertake bulk photo collection, product-photo matching, catalogue expansion or artificial image generation.

However:

* Preserve the existing photo-processing pipeline.
* Preserve existing image uploads.
* Preserve the maximum three photographs per product.
* Preserve catalogue and detail image variants.
* Preserve image ordering and replacement.
* Preserve duplicate detection.
* Preserve storage cleanup.
* Ensure all existing photo functionality works after the deployment changes.

Do not damage or simplify the photo system.

0.6 Ask before consequential assumptions

Most configuration and business decisions should already be represented in the repository.

Use the repository as the primary source of truth.

If an important ambiguity remains:

1. Identify the exact issue.
2. Explain why it matters.
3. Explain the available options.
4. Recommend the safest option.
5. Ask the user before making a consequential decision.

Do not repeatedly ask about details that can be discovered in the repository.

Do not invent:

* Business bank information.
* Fawran aliases.
* IBANs.
* Payment credentials.
* API endpoints.
* Provider capabilities.
* Production secrets.
* Invoice formats.
* Product prices.
* Stock quantities.
* Customer information.

For unresolved non-blocking matters, continue with safe implementation work and document the outstanding decision.

⸻

1. STAGE ONE — COMPLETE REPOSITORY FORENSIC AUDIT

Do not start by modifying code.

First perform a comprehensive investigation of the entire repository.

Inspect:

* Root-level files.
* All workspaces and packages.
* Frontend.
* Backend.
* Shared libraries.
* Prisma schemas.
* Database migrations.
* Tests.
* Build scripts.
* Deployment configurations.
* Environment examples.
* Documentation.
* Scripts.
* Workers.
* Cron jobs.
* Image processing.
* Static assets.
* Integrations.
* Security middleware.
* Authentication.
* Logging.
* Error handling.

Inspect the complete Git history where useful.

Search for:

* Vercel-specific functions.
* Vercel cron configuration.
* Serverless assumptions.
* process.env references.
* Hardcoded localhost URLs.
* Development-only code.
* Hardcoded service URLs.
* Local filesystem writes.
* Temporary-file handling.
* Unused dependencies.
* Duplicate implementations.
* Incomplete TODOs.
* Disabled functionality.
* Deprecated APIs.
* Missing error handling.
* Unhandled promise rejections.
* Inconsistent environment-variable names.
* Configuration that differs between development and production.

Do not conclude that a feature is working merely because its code exists.

Trace important functionality through:

Frontend → API → service → database → external integration → user-visible result.

1.1 Produce a feature inventory

Create a structured inventory of every major feature.

At minimum, include:

* Homepage.
* Product catalogue.
* Categories.
* Product detail.
* Product galleries.
* Search.
* Filtering.
* Shopping cart.
* Quantity management.
* Delivery calculation.
* Checkout.
* Qatar location selection.
* Order creation.
* Order management.
* Order status transitions.
* Payment status transitions.
* Invoices.
* Customer information.
* Reviews.
* Admin authentication.
* Admin dashboard.
* Product management.
* Photo management.
* Inventory.
* Email notifications.
* WhatsApp message generation.
* Google Sheets integration.
* Storage.
* Database backups.
* Background workers.
* Scheduled tasks.
* Public invoice access.
* Security and rate limiting.

For each feature, report:

* Relevant source files.
* API routes.
* Database models.
* External dependencies.
* Current implementation.
* Known defects.
* Test coverage.
* Production readiness.

Use these classifications:

* VERIFIED WORKING.
* IMPLEMENTED, NOT VERIFIED.
* PARTIALLY IMPLEMENTED.
* BROKEN.
* INCOMPLETE.
* EXTERNAL CREDENTIAL REQUIRED.
* USER CONFIRMATION REQUIRED.
* OBSOLETE OR UNUSED.

1.2 Create an implementation and regression matrix

Every discovered feature must have a corresponding verification plan.

Create:

docs/audits/FINALISATION_AUDIT.md

Create:

docs/audits/FINALISATION_TEST_MATRIX.md

These documents must be updated as implementation progresses.

Do not create a report that merely lists files. Explain the actual system behaviour and defects.

⸻

2. STAGE TWO — INVESTIGATE AND FIX THE QATAR CONNECTIVITY PROBLEM

This is a critical priority.

The client in Qatar has repeatedly experienced partial website loading.

The previously implemented static-first approach appeared to solve the problem temporarily, but the issue has returned.

The client supplied a photograph showing:

URL:

https://qleaves.qa/plants/dieffenbachia-upright

The website header and styling were visible, but the product content showed:

“We couldn’t reach QLeaves. Check your connection and try again.”

The page had Retry and Back controls.

This suggests that at least the frontend shell was available while a product-data request or another required dependency failed.

Do not assume this is caused by a missing automatic refresh interval.

Do not assume that Vercel, Supabase, DNS or the API is responsible without evidence.

Find the root cause.

2.1 Reconstruct the request lifecycle

Investigate:

* apps/web/src/features/catalog/ProductPage.tsx
* apps/web/src/features/catalog/product-api.ts
* apps/web/src/features/catalog/catalogue-client.ts
* apps/web/src/features/home/HomePage.tsx
* All API client utilities.
* React Query configuration.
* Cache and IndexedDB implementation.
* Static catalogue generation.
* Vercel rewrites.
* API routing.
* Vercel function configuration.
* Supabase connections.
* Image loading.
* Product-specific data fetching.

Inspect the current code rather than relying on earlier audit descriptions.

Determine precisely:

1. How the homepage obtains product data.
2. How the shop obtains product data.
3. How category pages obtain product data.
4. How product-detail pages obtain product data.
5. Which pages use IndexedDB.
6. Which pages use localStorage.
7. Which pages use static JSON.
8. Which pages depend exclusively on the API.
9. Which requests have timeouts.
10. Which requests retry automatically.
11. Which failures are converted into generic connection errors.
12. Whether cached data is invalidated too aggressively.
13. Whether a first-time visitor can browse without an API response.

2.2 Diagnose the actual failure

Test these resources independently:

* Main domain.
* WWW domain.
* Homepage.
* Static JavaScript.
* CSS.
* Static catalogue.
* Product-detail endpoint.
* Product images.
* Supabase Storage.
* API health endpoint.
* API readiness endpoint.
* Database connectivity.

Use the actual deployed environment where accessible.

Capture:

* DNS resolution.
* HTTP response status.
* Response headers.
* TLS errors.
* Connection timing.
* Time to first byte.
* Total response duration.
* Redirect chains.
* Failed network requests.
* Browser console errors.
* API logs.
* Server logs.
* Database errors.

Check for:

* DNS propagation or resolver inconsistencies.
* IPv4/IPv6 problems.
* TLS or certificate issues.
* CORS problems.
* Incorrect API base URLs.
* Vercel routing failures.
* Serverless function failures.
* Cold-start latency.
* Function timeouts.
* Regional network routing.
* Supabase connection failures.
* Database pool exhaustion.
* Storage permissions.
* Expired signed URLs.
* CDN caching errors.
* Stale HTML referencing missing hashed assets.
* Incorrect cache-control headers.
* Service-worker or browser-cache interference, if applicable.
* Unhandled frontend exceptions.
* Rate limiting.
* Incorrect environment variables.
* Third-party dependencies failing in Qatar.

The current project has historically used the Vercel Mumbai region (bom1). Verify the actual deployment configuration and measure whether regional routing is relevant.

Do not change the region simply because Qatar is geographically distant.

Test first.

2.3 Test from different networks

When possible, compare:

* The client’s actual Qatar ISP.
* A Qatar mobile network.
* A separate Qatar connection.
* An independent connection outside Qatar.

If the agent’s environment cannot access Qatar networks, explicitly state this limitation.

Do not claim that a Qatar-specific failure has been reproduced when it has only been simulated.

Ask the user to perform a clearly defined diagnostic test when actual Qatar network access is needed.

The test should collect:

* Browser name/version.
* Device.
* ISP.
* Approximate time.
* Exact URL.
* Whether homepage loads.
* Whether product page loads.
* Whether product photographs load.
* Whether checkout loads.
* Screenshots.
* Browser network HAR file, if possible.

Never request passwords, payment details or private customer information.

2.4 Fix the static-first architecture properly

The browsing experience must be resilient when the API is unavailable.

Use the existing static catalogue and cache infrastructure.

Expected behaviour:

Page/function	Required fallback
Homepage	Embedded or cached data
Shop	Cached/static catalogue
Category pages	Cached/static catalogue
Product detail	Find product in cached catalogue
Search	Search cached catalogue
Filters	Filter cached catalogue
Product descriptions	Cached/static data
Plant-care information	Cached/static data
Product images	Existing static/CDN assets
Cart	Preserve locally
Checkout	Require server validation
Order submission	Never falsely confirm

Investigate whether product detail can reuse the product already available through useCatalogue().

If the API fails, find the matching product by slug and render its available information.

Do not make the customer stare at a generic error page when a valid cached product exists.

If no cached product exists, display a useful error with retry and recovery guidance.

2.5 Implement controlled automatic recovery

Implement appropriate behaviour:

* Display cached product data immediately where available.
* Fetch updated data in the background.
* Retry transient failures with exponential backoff and jitter.
* Avoid infinite retries.
* Avoid multiple simultaneous requests for the same resource.
* Recover when connectivity returns.
* Refresh data when the browser becomes visible again.
* Use appropriate React Query invalidation.
* Preserve the user’s current page and cart.
* Display a subtle stale/offline indicator.
* Provide manual retry.
* Avoid unnecessarily refreshing the entire page.

Do not confuse data refresh with recovery from a failed network request.

Checkout must still revalidate authoritative prices, stock and availability on the server.

Prevent duplicate orders when a request succeeds server-side but the browser never receives its response.

2.6 Add meaningful diagnostics

Replace overly generic error handling with identifiable failure categories.

Examples:

* API_TIMEOUT.
* API_UNAVAILABLE.
* DATABASE_UNAVAILABLE.
* CATALOGUE_FALLBACK_USED.
* IMAGE_LOAD_FAILED.
* STORAGE_UNAVAILABLE.
* INVALID_API_RESPONSE.
* NETWORK_CONNECTION_FAILED.

Avoid exposing internal infrastructure details to customers.

Add safe diagnostic logging that does not leak credentials, personal data or payment details.

Create a report explaining the proven root cause, attempted experiments, findings, remaining uncertainty and final solution.

⸻

3. STAGE THREE — FAVRAN/F AWRAN PAYMENT WORKFLOW

The requested payment service is Fawran, Qatar’s instant bank-to-bank transfer service.

Do not confuse it with Fatora.

The client currently does not know whether their business bank account has a QR-code facility.

The bank is not yet known.

The initial requirement is a manual payment-verification workflow, not an invented automated gateway.

3.1 Research the actual payment service

Use current authoritative sources:

* Qatar Central Bank.
* The client’s bank, once identified.
* Official participating-bank documentation.
* Official QPay documentation, if relevant.

Investigate:

* Fawran registration.
* Personal versus corporate registration.
* Business aliases.
* Mobile-number identifiers.
* IBAN-based transfers.
* Payment-request features.
* Merchant functionality.
* QR-code support.
* QPay integration.
* Any supported APIs or payment-provider integrations.

Distinguish Fawran from Qatar Mobile Payment (QMP).

Do not assume that every Fawran account has a QR code.

Do not generate an arbitrary QR code and label it a Fawran payment QR.

Do not fabricate a payment API.

3.2 Build the manual Fawran workflow

Add Fawran as a distinct checkout payment method alongside Cash on Delivery.

The interface should use the existing QLeaves visual language.

The customer should be able to:

1. Select Cash on Delivery or Fawran.
2. Select Fawran to see the merchant’s verified payment instructions.
3. See the correct order amount.
4. See the approved recipient identifier.
5. Open/copy the payment identifier where practical.
6. Complete the transfer using their banking application.
7. Enter a transaction reference, if available.
8. Submit the order.

The client must supply and verify the actual payment details.

Use configuration or secure database-backed settings as appropriate.

Never hardcode invented payment details.

Do not expose confidential bank credentials.

If the merchant details are not yet known, build the workflow so the missing configuration can be completed later.

Do not prevent unrelated work from continuing.

3.3 Payment states

Keep these concepts separate:

Order status

* Pending.
* Accepted.
* Declined.
* Completed.

Payment status

* Pending.
* Paid.
* Failed.

Payment method

* COD.
* FAWRAN.

Use the existing naming conventions where possible. Avoid unnecessary enum rewrites.

The Fawran workflow should include:

* Payment method.
* Transaction reference.
* Submission timestamp.
* Verification timestamp.
* Verifying administrator.
* Payment status.
* Audit trail.
* Relevant order identifier.

Only the administrator can confirm payment.

A transaction reference or uploaded screenshot is not proof that funds have arrived.

The administrator must independently verify the incoming transaction.

3.4 Admin verification interface

Within the existing order-management interface:

* Show payment method.
* Show payment status.
* Show submitted transaction reference.
* Show verification state.
* Provide an explicit Confirm Payment action.
* Provide an explicit Mark Failed/Not Received action.
* Record who performed the action and when.
* Prevent accidental repeated confirmation.
* Preserve order status independently.
* Show clear confirmation feedback.

Do not let an order become paid merely because it is accepted.

Do not let a customer modify payment status.

Do not allow an invalid transition.

If a paid order is declined, clearly record that a refund/contact process is required.

Do not claim that an actual refund has been issued unless a verified refund operation has occurred.

3.5 Future automation

If official merchant APIs or QPay integration are available, document the possible future integration.

Do not implement speculative provider endpoints.

A future automated integration must include:

* Server-side credentials.
* Transaction creation.
* Order association.
* Signed webhook verification or authoritative server-side status checks.
* Idempotency.
* Duplicate-event handling.
* Failure and cancellation handling.
* Reconciliation.
* Refund support.

Browser redirects alone must never mark a payment as paid.

⸻

4. STAGE FOUR — WHATSAPP AND CUSTOMER COMMUNICATION

The existing system prepares WhatsApp messages using wa.me links.

It does not currently constitute a complete automatic WhatsApp messaging integration.

Preserve the existing manual-send behaviour unless an approved official WhatsApp API integration is introduced separately.

Inspect:

* AdminOrdersPage.tsx
* order-messages.ts
* Order status logic.
* Payment status logic.
* Invoice links.
* Customer language selection.

The messages must reflect BOTH order status and payment status.

4.1 Required message combinations

Order status	Payment status	Message intent
Pending	Pending	Order received; payment awaits verification
Pending	Paid	Payment confirmed; order awaits acceptance
Accepted	Paid	Order accepted and payment confirmed
Accepted	Pending	Order accepted; payment remains outstanding
Accepted	Failed	Payment failed; explain next steps
Declined	Pending	Order declined; no payment confirmed
Declined	Paid	Order declined; payment received; explain refund/contact procedure
Completed	Paid	Order completed and payment confirmed
Completed	Pending	Payment discrepancy; do not imply paid

Use business-approved wording where existing templates are available.

Support English and Arabic.

Do not translate product names, prices, customer names or invoice identifiers incorrectly.

Use the actual current order total after order edits.

Use the correct invoice URL.

Avoid including unnecessary sensitive information.

4.2 Message controls

The Pending, Accepted, Declined and Completed tabs should generate the correct message.

The generated text must reflect current database state, not stale frontend state.

Ensure:

* Correct customer.
* Correct order number.
* Correct amount.
* Correct payment method.
* Correct payment status.
* Correct invoice link.
* Correct language.
* Correct next step.

Test every combination.

Prevent misleading messages.

⸻

5. STAGE FIVE — COMPLETE RENDER DEPLOYMENT PREPARATION

This is a major project requirement.

Vercel remains untouched.

Render must become a fully independent deployment target.

Do not merely create a render.yaml and declare success.

The entire repository must be examined for deployment compatibility.

5.1 Target architecture

Investigate and implement the most suitable Render architecture for the existing monorepo.

Expected arrangement, subject to repository verification:

* Render Static Site for the React/Vite frontend.
* Render Web Service for the Express API.
* Render Background Worker where persistent worker execution is required.
* Render Cron Jobs for appropriate scheduled tasks.
* Existing Supabase PostgreSQL retained.
* Existing Supabase Storage retained.
* Resend retained.
* Google Sheets retained.

Do not move services without approval.

5.2 Frontend

Verify:

* Correct monorepo root and build command.
* Correct package installation.
* Correct workspace dependency handling.
* Correct Vite build output.
* Correct static publish directory.
* Correct API base URL.
* Correct production environment configuration.
* No localhost production URLs.
* No Vercel-only frontend assumptions.
* No secrets exposed through VITE variables.
* Correct asset paths.
* Correct cache headers.
* Correct SPA fallback.
* Direct refresh of product URLs.
* Direct refresh of category URLs.
* Direct refresh of admin URLs.
* Correct 404 behaviour.
* Correct domain configuration.
* HTTPS.
* Correct CORS and cookie behaviour.

Test:

/

/shop

/plants/dieffenbachia-upright

/admin

And representative routes from every major feature.

A direct URL must work when pasted into a new browser tab.

5.3 Backend

Prepare the Express API for a Render Web Service.

Verify:

* Dynamic PORT support.
* Correct host binding.
* Production build.
* Start command.
* Dependency installation.
* Prisma generation.
* Database configuration.
* Health checks.
* Readiness checks.
* Graceful shutdown.
* Signal handling.
* Connection cleanup.
* CORS.
* Cookies.
* HTTPS trust configuration.
* Session behaviour.
* Request timeouts.
* Logging.
* Error handling.
* Body-size limits.
* File-upload handling.
* Rate limiting.
* Server restart recovery.

Do not depend on in-memory state for critical correctness.

If multiple service instances are possible, ensure state is stored in a shared database or suitable shared service.

5.4 Database

Keep Supabase PostgreSQL for now.

Audit:

* Prisma schema.
* All migrations.
* Migration order.
* Database indexes.
* Constraints.
* Relations.
* Transactions.
* Connection pooling.
* DATABASE_URL.
* DIRECT_URL.
* PostgreSQL-specific behaviour.
* SQLite development compatibility.

Create a safe migration procedure.

Do not execute destructive migrations against production.

Use a separate staging database for migration rehearsal.

Verify:

* Orders.
* Order edits.
* Cancellations.
* Inventory reservations.
* Inventory restoration.
* Payments.
* Invoices.
* Customer data.
* Reviews.
* Admin users.
* Audit records.
* Notification outbox.

Prepare backup and recovery documentation.

5.5 Render Blueprint

Investigate and prepare an appropriate render.yaml.

It should describe the required services, commands, regions, health checks, scheduled jobs and environment-variable references.

Use Render’s supported Blueprint specification.

Official reference:

https://render.com/docs/blueprint-spec

Do not put secrets in YAML.

Do not use fictional credentials.

Do not hardcode an assumed bank or payment account.

Make sure the blueprint does not silently create a new production database when the intention is to retain Supabase.

Clearly distinguish:

* Automatically configurable values.
* External service credentials.
* Dashboard-only configuration.
* User approval requirements.

5.6 Vercel compatibility

Preserve the current Vercel demonstration.

Inspect whether source changes can remain compatible with both providers.

If a deployment-specific difference is unavoidable, isolate it using environment configuration or separate deployment configuration.

Do not create two divergent application codebases.

Do not make Render the default production target until the user approves the release.

5.7 Filesystem and persistence

Render services have an ephemeral filesystem by default.

Audit every file write.

Inspect:

* Product uploads.
* Review uploads.
* Temporary files.
* Invoice files.
* Exports.
* Backups.
* Generated documents.
* Logs.
* SQLite databases.
* Cache files.
* Worker state.

Use Supabase Storage or an appropriate persistent external store for persistent application files.

Never assume a local file will survive a deployment.

Do not put critical data in a Render Cron Job’s local filesystem.

Test uploads, replacements, deletion and cleanup.

5.8 Background workers and cron jobs

Identify every existing scheduled task.

Inspect:

* Email outbox.
* Notification retries.
* Product-storage cleanup.
* Database backup jobs.
* Scheduled reports.
* Existing Vercel cron endpoints.
* Other maintenance tasks.

Determine whether each should be:

* A Render Cron Job.
* A Render Background Worker.
* A normal API operation.

Do not run the same worker simultaneously in multiple places.

Prevent duplicate job execution.

Implement appropriate locking/idempotency.

Verify retries and recovery after service restart.

Document each schedule.

5.9 Deployment guide

Create a detailed document:

docs/deployment/RENDER_DEPLOYMENT.md

Include:

* Render account setup.
* Repository connection.
* Service creation.
* Monorepo configuration.
* Build commands.
* Start commands.
* Environment variables.
* External integrations.
* Supabase setup.
* Resend setup.
* Google Sheets setup.
* Cron/worker setup.
* Domains and DNS.
* HTTPS.
* Health checks.
* Database migration procedure.
* Backup procedure.
* Rollback.
* Troubleshooting.
* Staging-to-production release procedure.

Create a clear environment-variable inventory.

Never include real secret values.

⸻

6. STAGE SIX — COMPLETE EXISTING STORE FUNCTIONALITY

Do not neglect existing features while working on deployment.

Inspect and verify the entire customer journey.

6.1 Homepage

Verify:

* Homepage bootstrap.
* Product shelves.
* Category navigation.
* New-arrival sections.
* Product cards.
* Responsive layout.
* Product images.
* Navigation.
* Search.
* Footer.
* Error states.

Important desktop fifth-card defect

The client previously observed product rows showing four product cards with an empty fifth position.

Investigate the actual root cause.

Potential areas:

* Grid column configuration.
* CSS widths.
* Hidden cards.
* Array slicing.
* Pagination.
* Product filtering.
* Conditional rendering.
* Missing data.
* Carousel logic.
* Product visibility.
* Responsive breakpoint transitions.

Do not blindly force five columns.

Determine whether the data contains four or five products and whether the layout creates an unexplained empty slot.

Test every homepage product shelf at:

* 1024px.
* 1280px.
* 1440px.
* 1600px.
* 1920px.

Ensure card count, spacing and alignment are correct.

6.2 Category rail

Investigate the previous mobile category rail shaking/jittering.

Inspect:

* CategoryRail.tsx.
* Related CSS.
* Autoplay.
* Scroll snapping.
* requestAnimationFrame.
* scrollLeft.
* Recentering.
* Manual touch scrolling.
* RTL.
* Intersection Observer.
* Visibility changes.

Determine whether multiple animation loops or scroll handlers conflict.

Preserve:

* Touch interaction.
* Autoplay where intended.
* Reduced-motion support.
* RTL.
* Looping.
* Responsive behaviour.

The category layout should maintain two complete category cards on mobile/tablet and an appropriate larger layout on desktop, consistent with the existing design intent.

6.3 Product cards

Investigate:

* Uneven card heights.
* Product image aspect ratios.
* Misaligned footers.
* Missing Add to Cart buttons.
* Price display.
* Out-of-stock behaviour.
* Zero-price behaviour.
* Mobile alignment.

Zero-price products must remain non-purchasable and show an appropriate “Price coming soon” state.

Do not allow an unavailable product to be purchased merely to fill a visual space.

6.4 Product detail

Verify:

* Product slug routing.
* Product information.
* Price.
* Stock.
* Quantity.
* Gallery.
* Image transitions.
* Care information.
* Product size.
* Add to Cart.
* Related products.
* API fallback.
* Arabic/English.
* Mobile layout.

The existing gallery uses separate photo interval and crossfade timing.

Inspect the existing values and adjust them only after visual testing.

The client previously requested faster slideshow transitions.

Do not confuse how often photographs change with the duration of the crossfade.

6.5 Search and catalogue

Verify:

* Search from the first character.
* Case-insensitive matching.
* Arabic and mixed-language search.
* Indexed catalogue.
* Cached catalogue.
* Product filters.
* Category navigation.
* Empty states.
* Loading states.
* Network recovery.

Do not degrade search performance.

6.6 Cart and checkout

Verify:

* Quantity increase/decrease.
* Item removal.
* Cart persistence.
* Delivery calculation.
* Delivery progress.
* Checkout form.
* Customer details.
* Phone validation.
* Qatar location selection.
* Map.
* Address fields.
* Payment selection.
* Order submission.
* Order confirmation.
* Duplicate-submission protection.

The cart should survive transient API failures.

Do not silently change prices or stock using stale data.

6.7 Qatar location functionality

Preserve the Qatar-specific map.

Verify:

* Qatar boundary.
* Map tiles.
* Self-hosted PMTiles.
* Fonts.
* GPS.
* Location search.
* Reverse geocoding.
* Address completion.
* Manual fallback.
* Location validation.
* Saved delivery location.
* Admin order location display.

A customer must not accidentally submit an out-of-Qatar location.

Do not remove the existing location-confirmation safeguards.

6.8 Admin

Verify all admin sections and operations.

Include:

* Dashboard.
* Products.
* Orders.
* Invoices.
* Reviews.
* Settings.
* Photo management.
* Sales.
* Expenses, if implemented.
* Notifications.
* Google Sheets status.
* Authentication.
* Permissions.

Inspect the previous alignment problem in Orders, Products and Invoices filters.

Ensure:

* Consistent control heights.
* Proper spacing.
* Search and sort alignment.
* Date filter alignment.
* Responsive wrapping.
* Mobile label placement.
* No horizontal overflow.
* Correct RTL behaviour.

Do not damage invoice print styling.

6.9 Invoices

Preserve the existing invoice structure and business calculations.

Do not invent a new invoice design.

The client may provide an additional visual reference later.

Verify:

* Invoice generation.
* Invoice number.
* Customer details.
* Product lines.
* Quantities.
* Prices.
* Delivery fee.
* Discounts.
* Totals.
* Order/payment status.
* Public invoice links.
* Printing.
* Mobile readability.
* PDF behaviour where implemented.

Test edited orders and invoice consistency.

Do not change historical invoice totals without a justified migration and explicit approval.

6.10 Inventory and order integrity

Verify:

* Stock reservation.
* Stock decrement.
* Order edits.
* Cancellation.
* Restoration.
* Duplicate requests.
* Concurrent order submissions.
* Invalid quantity.
* Out-of-stock conditions.
* Manual adjustments where supported.

Use transactions and idempotency.

Do not let retries decrement stock twice.

Do not let cancellation restore stock twice.

Preserve historical audit records.

⸻

7. STAGE SEVEN — EMAIL, WHATSAPP AND GOOGLE SHEETS

7.1 Resend

The earlier audit identified a possible mismatch between the intended recipient and the test/default recipient.

The intended client notification address is:

qleaves.qa@gmail.com

Verify the actual configuration.

Inspect:

* ORDER_NOTIFICATION_EMAIL.
* EMAIL_FROM.
* Provider API key.
* Resend sender verification.
* Outbox.
* Retry logic.
* Delivery state.
* Duplicate prevention.
* Worker schedule.

Do not hardcode the email address in source code if configuration is the established design.

The intended recipient must be configurable and verified.

The sender must use a verified domain/address.

Do not claim successful live delivery from mocked tests.

Test with an approved test recipient first.

7.2 Google Sheets

Verify the complete invoice/order sync workflow.

Inspect:

* Authentication.
* Spreadsheet identifiers.
* Credentials.
* Column mapping.
* Data formatting.
* Duplicate prevention.
* Retry behaviour.
* Failure reporting.
* Admin-triggered sync.
* Automatic sync, if implemented.

Do not expose credentials in the browser.

Do not duplicate invoices or rows during retry.

7.3 WhatsApp

Preserve the existing click-to-send workflow.

Update the message generator to account for payment status as described in Stage Four.

Do not claim that WhatsApp messages are automatically sent if the implementation only opens a pre-filled chat.

If a genuine WhatsApp Business API is considered, treat it as a separate integration requiring approval and credentials.

⸻

8. STAGE EIGHT — SECURITY AUDIT AND HARDENING

Perform a genuine security review of the entire application.

Use current authoritative references.

Mandatory references:

OWASP Top 10:2025:
https://owasp.org/www-project-top-ten/

OWASP ASVS:
https://owasp.org/www-project-application-security-verification-standard/

OWASP Cheat Sheet Series:
https://cheatsheetseries.owasp.org/

Playwright:
https://playwright.dev/docs/

OpenAI Codex Playwright Interactive skill:
https://github.com/openai/skills/blob/main/skills/.curated/playwright-interactive/SKILL.md

Render deployment documentation:
https://render.com/docs/

Research current security advisories relevant to the actual dependencies and technologies in this repository.

Do not add speculative security packages without understanding their effect.

8.1 Authentication and sessions

Inspect:

* Password hashing.
* Session handling.
* Cookies.
* CSRF.
* SameSite.
* Secure flags.
* Session expiry.
* Login throttling.
* Account enumeration.
* Password reset.
* Admin roles.
* Logout.
* Session invalidation.

Verify that production cookies work across the intended frontend/API domain arrangement.

8.2 Authorization

Test every protected route.

Verify:

* Anonymous users cannot access admin operations.
* Customers cannot modify other customers’ orders.
* Customers cannot modify payment status.
* Admin permissions are enforced server-side.
* Public invoice links reveal only permitted information.
* Product-management endpoints are protected.
* Upload endpoints are protected.
* Google Sheets operations are protected.

Do not rely on frontend route guards alone.

8.3 Injection and input validation

Inspect:

* Prisma queries.
* Raw SQL.
* Zod validation.
* Request parameters.
* Query strings.
* File names.
* Uploaded files.
* HTML rendering.
* Search.
* Invoice identifiers.
* URL parameters.

Test malformed and hostile inputs safely.

8.4 File uploads

Verify:

* MIME validation.
* File signatures.
* Dimensions.
* File size.
* Allowed formats.
* Duplicate detection.
* Path traversal protection.
* Storage permissions.
* Signed URL expiry.
* Upload authorization.
* Orphan cleanup.

Do not trust file extensions alone.

Preserve existing upload limits and functionality.

8.5 Security headers and deployment

Inspect:

* CSP.
* CSP report-only/enforcement.
* HSTS.
* X-Frame-Options.
* X-Content-Type-Options.
* Referrer policy.
* CORS.
* Cache headers.
* Rate limits.
* HTTPS.
* Secrets.
* Environment files.
* Logging.

The previous audit identified CSP as report-only.

Investigate whether it can be safely enforced.

Do not switch to enforcement without testing all required integrations and assets.

8.6 Supply chain

Run dependency audits.

Investigate:

* Known vulnerabilities.
* Abandoned packages.
* Unexpected install scripts.
* Unpinned or unsafe dependencies.
* Lockfile integrity.
* Transitive dependency risks.

Do not automatically update every dependency to its newest major version.

Use controlled upgrades with regression tests.

8.7 Data protection

Inspect logs and public responses for:

* Customer addresses.
* Phone numbers.
* Authentication tokens.
* Payment details.
* Internal database errors.
* API secrets.
* Signed storage URLs.
* Private invoice information.

Ensure logs are useful without exposing sensitive data.

Create a security findings report with severity, evidence, affected files, remediation and verification.

⸻

9. STAGE NINE — PLAYWRIGHT TESTING IS MANDATORY

Do not treat Playwright as an optional final check.

Use Playwright to investigate existing defects, validate fixes and test the complete deployed experience.

Read and follow:

https://github.com/openai/skills/blob/main/skills/.curated/playwright-interactive/SKILL.md

If that workflow is unavailable, use the installed Playwright tooling or the official Playwright CLI skill:

https://github.com/openai/skills/blob/main/skills/.curated/playwright/SKILL.md

Do not install a skill or change Codex security settings blindly.

Follow the actual environment’s available tools and security requirements.

9.1 Required viewport matrix

Test at:

* 320px.
* 375px.
* 390px.
* 430px.
* 768px.
* 1024px.
* 1280px.
* 1440px.
* 1600px.
* 1920px.

Test desktop, tablet and mobile separately.

Use mobile device emulation with touch capabilities where available.

Do not simply resize a desktop browser and call it mobile testing.

9.2 Visual checks

Inspect:

* Horizontal overflow.
* Vertical clipping.
* Misalignment.
* Missing cards.
* Blank grid positions.
* Broken images.
* Text overflow.
* Button visibility.
* Modal placement.
* Fixed header behaviour.
* Sticky elements.
* Navigation.
* RTL.
* Font rendering.
* Touch targets.
* Initial viewport composition.

Capture screenshots.

Review the screenshots visually.

Do not accept numeric viewport checks as a substitute for actual visual review.

9.3 Functional checks

Test real interactions:

* Navigation.
* Search.
* Filters.
* Category rail.
* Product gallery.
* Add to Cart.
* Quantity changes.
* Cart removal.
* Checkout.
* Map.
* Payment method selection.
* Fawran submission.
* Admin verification.
* Order status.
* WhatsApp message generation.
* Invoice.
* Product editing.
* Image upload.
* Image replacement.
* Authentication.
* Logout.

Use realistic test data.

Never use real customer payment details.

9.4 Network-failure scenarios

Use Playwright request interception and browser network controls.

Test:

* API offline.
* API timeout.
* 500 responses.
* 502 responses.
* 503 responses.
* Invalid JSON.
* Slow response.
* Failed image host.
* Supabase Storage unavailable.
* Reconnection.
* Page refresh during request.
* Duplicate order submission.
* Lost response after successful server-side order creation.

Test both cold-cache and warm-cache visitors.

9.5 Browser errors

Capture and inspect:

* Console errors.
* Failed network requests.
* Unhandled exceptions.
* Failed resources.
* Accessibility issues that affect real usability.
* Broken navigation.
* Hydration or rendering problems, if applicable.

Use traces and screenshots for failed tests.

Official reference:
https://playwright.dev/docs/trace-viewer

9.6 Regression tests

Create or extend durable automated Playwright tests in the repository.

Do not perform only temporary manual browser interactions.

Each important defect must have a regression test.

The final report must state:

* Tests executed.
* Tests passed.
* Tests failed.
* Tests skipped.
* Tests blocked.
* Viewports tested.
* Browser/network conditions tested.
* Screenshots and traces generated.
* Remaining risks.

Never claim a test passed if it was not executed.

⸻

10. STAGE TEN — PERFORMANCE AND RELIABILITY

Investigate:

* Cold starts.
* API latency.
* Database connection time.
* Static asset delivery.
* Catalogue size.
* Browser caching.
* Image delivery.
* JavaScript bundle size.
* Font loading.
* Unnecessary API calls.
* Duplicate requests.
* React rendering.
* Memory usage.
* Worker retries.
* Database pool exhaustion.

The client’s primary requirement is speed and reliability.

Do not add automatic refreshes that create excessive requests.

Use sensible cache lifetimes and stale-while-revalidate behaviour.

Test the website with:

* Fast network.
* Slow 3G.
* Offline.
* Intermittent connection.
* Cold browser cache.
* Warm browser cache.

Measure actual performance instead of merely reporting Lighthouse scores.

⸻

11. STAGE ELEVEN — IMPLEMENTATION ORDER

After the forensic audit, produce a plan and implement in controlled stages.

Recommended order:

Priority 1 — Reliability

* Reproduce the Qatar failure where possible.
* Fix the static-first product-detail gap.
* Fix catalogue recovery.
* Improve network recovery.
* Fix incorrect error handling.

Priority 2 — Existing visible defects

* Desktop fifth-card issue.
* Category rail jitter.
* Product-card alignment.
* Add-to-cart visibility.
* Admin filter alignment.
* Product gallery timing.
* Mobile responsive issues.

Priority 3 — Payments and communications

* Fawran manual workflow.
* Payment verification.
* Admin payment controls.
* Payment-aware WhatsApp messages.
* English/Arabic message support.

Priority 4 — Complete existing integrations

* Resend.
* Google Sheets.
* Storage.
* Workers.
* Cron jobs.
* Invoices.
* Inventory.
* Order lifecycle.

Priority 5 — Render deployment

* Independent configuration.
* Render Blueprint.
* Frontend.
* API.
* Workers.
* Cron.
* Environment variables.
* Staging deployment.
* Documentation.

Priority 6 — Full regression and security

* Unit.
* Integration.
* PostgreSQL.
* Playwright.
* Security.
* Responsive.
* Failure recovery.
* Deployment acceptance.

You may change the order if the forensic audit demonstrates a dependency, but explain why.

Do not skip a priority silently.

⸻

12. STAGE TWELVE — DEPLOYMENT AND RELEASE ACCEPTANCE

The current Vercel deployment must remain untouched.

Prepare a separate Render staging deployment.

Before staging deployment:

* Verify repository build.
* Verify frontend build.
* Verify API build.
* Verify Prisma generation.
* Verify staging database.
* Verify migrations.
* Verify external service configuration.
* Verify workers.
* Verify cron.
* Verify health checks.

After deployment, run the full Playwright suite against the actual Render URL.

Verify:

* Direct routes.
* Refreshes.
* Product browsing.
* Product detail.
* Cart.
* Checkout.
* Map.
* Fawran workflow.
* Admin.
* Invoices.
* Email.
* Google Sheets.
* Uploads.
* Background jobs.
* Network recovery.

Check Render logs.

Check restart behaviour.

Check database connectivity.

Check external services.

Check that no important data is stored only on the ephemeral filesystem.

Prepare rollback instructions.

Do not connect the final production domain until the user approves.

Do not migrate production data without approval.

Do not deploy to the live production environment without explicit approval.

⸻

13. REQUIRED DELIVERABLES

The work is not complete until the following documents and artifacts exist or their absence is explicitly justified.

1. docs/audits/FINALISATION_AUDIT.md
2. docs/audits/FINALISATION_TEST_MATRIX.md
3. docs/audits/SECURITY_AUDIT.md
4. docs/audits/QATAR_CONNECTIVITY_INVESTIGATION.md
5. docs/deployment/RENDER_DEPLOYMENT.md
6. render.yaml, if appropriate for the verified architecture.
7. Environment-variable inventory/example file with placeholders only.
8. Playwright regression tests.
9. Playwright screenshots and traces for important failures.
10. Database migration and backup instructions.
11. External integration inventory.
12. Deployment rollback instructions.
13. Final acceptance report.

The reports must distinguish actual verified behaviour from assumptions and external configuration that remains unavailable.

⸻

14. DEFINITION OF DONE

The assignment is complete only when all of the following are satisfied.

Storefront

* Homepage works.
* Product detail works.
* Cached product fallback works.
* Search works.
* Categories work.
* Product cards are aligned.
* No unexplained blank fifth-card positions.
* Category rail does not shake.
* Cart works.
* Checkout works.
* Qatar location validation works.
* Mobile and desktop layouts are verified.
* Arabic and English remain functional.

Payments and orders

* COD remains functional.
* Fawran manual payment workflow works with verified merchant details.
* Payment verification is administrator-controlled.
* Payment and order statuses remain separate.
* WhatsApp messages reflect the correct status.
* Duplicate orders are prevented.
* Inventory integrity is preserved.
* Declined paid orders have an explicit refund-handling process.

Integrations

* Resend configuration is verified.
* Google Sheets integration is verified.
* Supabase Storage is verified.
* Database connectivity is verified.
* Workers and scheduled jobs work.
* Invoice links and generation work.

Security

* Admin authorization is enforced.
* Customer data is protected.
* Upload validation works.
* Secrets are not exposed.
* Production cookies and HTTPS work.
* No critical or high-severity unresolved security issue is silently ignored.

Deployment

* Existing Vercel demonstration remains untouched.
* Render frontend builds and deploys.
* Render API builds and deploys.
* Supabase connections work.
* Storage works.
* Workers and cron jobs work.
* Direct URL refresh works.
* Staging Playwright tests pass.
* Rollback procedure is documented.
* No production migration occurs without approval.

QA

* Required viewport matrix tested.
* Required functional flows tested.
* Network failure scenarios tested.
* Visual screenshots reviewed.
* Regression tests added.
* All failures documented.
* No fabricated test results.

⸻

15. FINAL REPORT FORMAT

When finished, present a clear report containing:

A. Executive summary

What was fixed and what remains.

B. Original defects

Each defect, its actual root cause and evidence.

C. Changes made

Files changed, purpose and implementation details.

D. Qatar connectivity

What failed, where it failed, how it was reproduced and how it was fixed.

E. Fawran

Implemented workflow, verified capabilities and outstanding bank-specific information.

F. Render readiness

Services, build commands, configuration, integrations and staging results.

G. Security

Findings, severity and remediation.

H. Testing

Exact commands, results, Playwright coverage, screenshots and traces.

I. Remaining questions

Only decisions that genuinely require the user’s input.

J. Deployment instructions

Exact steps required to move from Vercel demonstration to approved Render production deployment.

K. Release readiness

Use one of:

* READY FOR STAGING.
* STAGING VERIFIED — AWAITING APPROVAL.
* NOT READY — BLOCKERS REMAIN.

Never mark production ready based solely on a successful local build.

⸻

FINAL INSTRUCTION

Be methodical, evidence-driven and conservative with business-critical data.

Inspect before changing.

Understand before refactoring.

Test before claiming success.

Preserve Vercel.

Prepare Render independently.

Keep Supabase for now.

Do not invent Fawran capabilities or merchant details.

Do not touch the client’s live production data without approval.

Do not omit existing features merely because they are not part of the most visible customer journey.

The goal is a complete, reliable, secure and deployable QLeaves system, not a collection of isolated patches.

Start with the repository audit and implementation plan. Ask the user about genuinely blocking business decisions before proceeding with those specific decisions. Continue safe, independent investigation and implementation wherever possible.

The final result must be a website that can continue being demonstrated on Vercel and can subsequently be deployed to Render without rewriting the application or discovering missing infrastructure at the last moment.