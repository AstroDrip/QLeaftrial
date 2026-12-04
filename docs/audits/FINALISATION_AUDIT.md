# QLeaves finalisation audit

Baseline is clean main at da2180b. Review scope includes the npm workspaces, Prisma histories, Vercel routing, test harnesses, catalogue/media scripts, operations runbooks and 28 pre-existing Markdown files. See the [November 30 inventory](production/FULL_SYSTEM_FORENSIC_AUDIT_2026-11-30.md) for the underlying route and model map. Historical deployment claims require independent verification.

| Feature and status | Current path and evidence | Remaining work |
| --- | --- | --- |
| Homepage, categories, catalogue, search and filters — VERIFIED WORKING locally | Vite embeds home bootstrap. HomePage and CatalogPage use catalogue-client and catalogue-view. /api/v1/catalogue publishes Product, Inventory and ProductMedia data. Browser storage and build snapshot provide parallel display sources. | Check shelves and full viewport matrix. Render must generate a snapshot. |
| Product detail and gallery — PARTIALLY IMPLEMENTED | ProductPage uses /api/v1/products/:slug, ProductGallery and PlantCare. The catalogue already contains public care and media data, but the direct route bypasses it. | Reuse the catalogue for detail, handle transient recovery, preserve authoritative not-found. |
| Cart, quantity and delivery — VERIFIED WORKING locally | Zustand cart storage, CheckoutPage, order schemas, and delivery.ts. Below 150 QAR the fee is pending, at or above 150 it is free. | Update README and verify revised checkout flows. |
| Qatar location — VERIFIED WORKING locally | LocationPicker, local PMTiles and /api/v1/geo routes. Orders persist OrderDeliveryLocation. | Real-device map, manual fallback and storage reachability. |
| Order creation and inventory — VERIFIED WORKING locally | POST /api/v1/orders and order.service.ts write Order, OrderItem, Inventory and outbox transactionally. PostgreSQL tests cover identical keys and competing stock updates. | Repeat after payment schema changes. Manual stock edits lack an audit record. |
| Order management, statuses, invoices and sales — VERIFIED WORKING locally | AdminOrdersPage and AdminInvoicesPage call /api/v1/admin/orders and /admin/invoices. Order and AdminAuditLog track state transitions. Signed public links serve /api/v1/invoices/:orderNumber. | Confirm final payment/refund policy and invoice states. |
| Payments — PARTIALLY IMPLEMENTED | COD and legacy PAYMENT_LINK use manual staff status updates. No Fawran configuration or dedicated transfer reference. | Implement configured manual flow while preserving legacy records. Exact amount below the free-delivery threshold needs an approved workflow. |
| WhatsApp — PARTIALLY IMPLEMENTED | order-messages.ts builds prefilled links from admin order state. Shop staff send them in WhatsApp. | Confirm all payment and order combinations, both languages, and fresh server state. |
| Admin auth and dashboard — VERIFIED WORKING locally | Auth routes, Argon2, AdminUser and Session, Auth middleware, store settings, dashboard and paginated lists. | Recheck sessions and same-origin policy on Render HTTPS. |
| Products, photos and reviews — VERIFIED WORKING with stand-ins | Admin product and review routes, ProductMedia and CustomerReview. Production uses signed Supabase uploads and staged object finalization. | Real staging bucket and orphan cleanup require credentials. |
| Email, Sheets and scheduled tasks — EXTERNAL CREDENTIAL REQUIRED | Resend and Sheets work behind NotificationOutbox with DB leases, retries and admin actions. Vercel has a daily worker call. Sheets mirrors delivered and paid rows. | Confirm recipient, sender DNS, sheet credentials, and independent Render scheduling. |
| Backups — VERIFIED WORKING locally | backup.ts and isolated PostgreSQL restore drill verify data fidelity. | Approved staging backup destination and production retention policy. |
| Rate limiting, headers and errors — PARTIALLY IMPLEMENTED | DB-backed rate limits, same-origin mutation guard, request IDs and report-only CSP. Vercel supplies static response headers. | Map headers to Render and test against real assets before CSP enforcement. |

## Implementation order

1. Record connectivity evidence and prove cold-cache product recovery in Playwright.
2. Verify category movement and product grid against the reported layouts before changing them.
3. Add gated manual Fawran, admin verification and payment-aware messaging after the delivery and refund decisions.
4. Rehearse integrations against isolated services. Prepare a same-origin Render target with its own scheduler and staging database.
5. Execute local and remote acceptance, audit dependencies and complete the release report. Production deployment, DNS and data changes require approval.

Local work completed across all workstreams. See [local acceptance](FINALISATION_ACCEPTANCE.md) for test counts and outstanding staging gates. Render readiness remains conditional on isolated staging verification, and bank activation remains conditional on verified merchant details.
