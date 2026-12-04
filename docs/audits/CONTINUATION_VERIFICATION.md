# QLeaves continuation verification

**Local development and verification only.** Production, Vercel, Render, the existing Supabase data, and external recipients were outside this authorized test pass. The original and continuation briefs are preserved as [MASTER_PROMPT.md](MASTER_PROMPT.md) and [CONTINUATION_MASTER_PROMPT.md](CONTINUATION_MASTER_PROMPT.md).

## A. Baseline and changes

The starting point was `main` at `da2180b` overlaid with the previous uncommitted finalisation work. The continuation adds the two provider-specific reseller inventory migrations, localized customer ordering and sourcing controls, permanent eligible decline clearing, signed invoice reference submission, and weekly and selected invoice printing. The storefront continues to use its existing static catalogue and live recovery. See the [baseline and plan](CONTINUATION_BASELINE.md).

## B. Order and stock invariants

- New Pending requests do not touch free physical stock. Checkout still requires a published, priced plant, a valid quantity, and a server-calculated price. The checkout fingerprint and notification outbox remain in the same order transaction.
- Accepting an order claims its state first and allocates at most the physically available amount in deterministic product order. Each line carries reserved and fulfilled quantities. Admin cards show current pending shortages and the remaining accepted shortage. Stock receipts carry an operation ID so a retry cannot add inventory twice.
- Declining releases reserved units only. The explicit restore operation verifies publication/pricing, keeps historical line prices, records an audit event and restores eligible orders to Pending without allocating inventory. Paid, refund-pending and Sheets-synced records are excluded from the normal deletion path. The count used in the confirmation covers eligible orders across all pages.
- A shortage blocks dispatch and delivery. Delivery consumes the reservations already deducted and records fulfilment without another deduction. The append-only movement table records admin identity, order ID, free stock before and after, quantity and reason. Fulfilment quantity describes units delivered while free stock stays unchanged.
- The migration marks previously open orders as already reserved and delivered lines as fulfilled. It leaves physical inventory balances unchanged. The six-status legacy fixture passed on both SQLite and PostgreSQL.

## C. Payments and D. invoices

COD shows the existing unpaid state until staff confirm receipt. Fawran remains manual and depends on verified merchant details. When a signed invoice is eligible, a customer can submit a transfer reference after the fee is final. A reference changes the displayed verification state and cannot mark payment Paid. Admin acceptance, payment confirmation, and stock fulfilment remain independent. The invoice list adds search by the displayed invoice identifier, Monday–Sunday grouping, and combined printing of up to 25 selected invoices using the existing QLeaves invoice component. Individual sharing uses the signed invoice URL.

## E. Storefront and F. external readiness

The baseline snapshot contained 117 published catalogue entries, of which 90 were unpriced. It is historical and was not imported or edited for the tests. The live Qatar ISP condition, real supplier/fulfilment operations, Supabase Storage writes, Resend delivery, Sheets writes, scheduler and Render hosting remain external acceptance items. No provider settings or live records changed.

Product-card dwell time changed from 4.5 seconds to 3.6 seconds, and detail-gallery dwell time changed from 5 seconds to 4 seconds. The 650 ms fade, 15-second manual hold, visibility handling and reduced-motion preference remain in the gallery. The first browser pass advanced the photo but missed the intermediate opacity frames. The revised crossfade explicitly applies the hidden layer style before revealing a cached photo. Direct visits to an order confirmation without a matching browser record now show a neutral message.

## G. Verification evidence and H. remaining gates

This verification was run on Node 24.23.0. The local browser harness uses a production-mode frontend build alongside a fixture-only Express API, SQLite database and in-memory photo provider. It does not send real emails. Initial parallel runs encountered local startup, loopback and timing problems. Final results and limitations are recorded below.

| Check | Recorded result |
| --- | --- |
| Type checks and build | API, web and Vercel entry-point TypeScript checks passed. API compilation and Vercel configuration smoke check passed. The first full browser run built the production frontend successfully. |
| SQLite migration history | All 25 scripts applied to a temporary database. The reseller migration preserved the stock counters and migrated six legacy item states. |
| PostgreSQL migration history and concurrency | All 15 scripts applied to temporary PostgreSQL with the same legacy checks. Separate application-level races covered duplicate checkout, competing allocations, cancellation and receipt retries, and fulfilment. |
| PostgreSQL Vitest harness | Prisma migration CLI returned `P1001` against the temporary loopback service. The direct PostgreSQL results above are the evidence for the exercised scenarios. |
| SQLite API runs | Initial full run recorded 284 passes and ten failures. Three failures asserted the previous stock or paid-order deletion behavior. Five production workflow checks reached their timeout. Two startup probes inherited variables from the ignored developer `.env`. The final focused run passed all 23 checkout, order integrity, inventory and signed transfer-reference tests. Two direct startup probes passed with explicitly empty configuration values. The SQLite test setup now explicitly selects SQLite and clears provider credentials. |
| Production configuration suite | All 18 focused tests passed, including PostgreSQL client generation and validation, provider selection and deployment environment checks. |
| Frontend Vitest runs | Full run recorded 316 passes and one Admin Orders failure. Subsequent focused runs passed all six Admin Orders tests, all four order confirmation tests and all eight photo slideshow tests. |
| Full browser run | 88 passed, six failed, ten intentional duplicate viewport cases skipped. Phone reseller allocation and dispatch, phone Fawran fee and verification workflow, invoice search and selected Arabic A4 printing passed. Failures involved both card crossfade measurements, desktop reseller and Fawran timeouts, desktop signed invoice visibility and desktop pagination. |
| Focused browser rechecks | Both card crossfades, both product galleries and both reduced-motion cases passed. The phone and desktop reseller and Fawran workflows passed. The initial 320px Arabic admin check found horizontal overflow on Orders. After the admin grid fix, the six-check browser run passed signed invoice visibility, admin pagination and fit checks for the order, product and invoice controls in both languages at 320, 375, 390, 430, 768, 1024, 1280, 1440, 1600 and 1920px. |
| Final invoice layout | All four focused browser cases passed after the mobile invoice search and grouping controls were made full width. That run checked the alignment matrix and generated the selected two-page Arabic A4 PDF on phone and desktop. The 390px Arabic invoice filter screenshot was inspected. |
| Notification and worker tests | The seven notification tests passed with a simulated provider, including enqueue, retry, deduplication, failed delivery visibility and worker authorization. Durable outbox worker tests also passed. Actual inbox delivery remains unverified. |

Release approval requires an isolated staging deployment and evidence for the external acceptance items above. The approved test scope used only temporary databases and fixtures for write operations. The connected database requires reviewed migration and backup procedures before rollout. For live email, configure the verified Resend sender, shop recipient, provider key, worker secret and scheduler, then check a controlled order's inbox delivery and outbox status.
