# Finalisation test matrix

Baseline results from da2180b precede this assignment. They are not release results.

See [local acceptance](FINALISATION_ACCEPTANCE.md) for the new runs and outstanding release gates.

The [continuation baseline and plan](CONTINUATION_BASELINE.md) adds reseller allocation, declined-order recovery, signed Fawran reference submission, and weekly and batch invoice flows. Results for that follow-up are recorded separately in [continuation verification](CONTINUATION_VERIFICATION.md).

| Coverage | Durable checks | Baseline | Release gate |
| --- | --- | --- | --- |
| Homepage, catalogue, search, categories | Web Vitest, journeys, category-rail, mobile-overflow | 307 web tests passed | All requested widths, EN and AR, slow and failed catalogue, actual autoplay movement |
| Detail, gallery, images | ProductPage, product-photos, browser recovery | Existing unit coverage | Cold/warm cache, timeout, 500/502/503, malformed responses, missing products, image origins, offline and reconnect |
| Cart, quantity, checkout, map | CartPage, CheckoutPage, order-submission, journeys | Existing unit coverage | Real interactions, location and manual fallback, refresh and lost order response |
| Inventory, totals, orders and invoices | SQLite API, PostgreSQL, invoice-link, journeys | 288/289 SQLite, 11/11 PostgreSQL | Both migration histories, transaction replays, paid and declined cases, invoices and backups |
| Payments and WhatsApp | Checkout, API state transitions, admin and message suites | Legacy COD and payment link | Fawran submission, optional reference, admin verification, failed transfer, refund follow-up, EN/AR combinations |
| Admin, reviews and photos | Admin workspace tests, journeys, storage stand-ins | Local coverage | Login/logout, authorization, paginated lists, signed upload and replacement against staging |
| External delivery and persistence | Outbox/Sheets/Storage tests and staging smoke | Local stand-ins | Real approved test email, Sheets row retry, restart recovery, storage cleanup and backup |
| Deployment and security | Config checks, dependency audit, ASVS review and staging Playwright | Vercel configuration smoke passed | Render direct routes, cookies, headers, readiness, cron, deployment provenance and approved rollback |
