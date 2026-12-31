# QLeaves project record

**Checkpoint: December 30, 2026.** This record captures the reviewed architecture and current owner decisions. It describes repository state; it does not claim external deployment or database changes.

## Active architecture

- Storefront: React + Vite. API: Node.js + Express.
- Runtime data access: direct parameterised PostgreSQL queries through `pg`. No Prisma runtime.
- Production database: Supabase PostgreSQL. Local automated DB tests use disposable PostgreSQL.
- The baseline contained 30 project-owned SQL migrations through `9t_green_spaces_projects`. This work adds `9u_manual_customer_story_consent` (31 total); it is not applied to Supabase. Migrations are never automatic.
- Product media metadata is in PostgreSQL; objects are in Supabase Storage. Preserve IDs, assignments, URLs, photo order and publication state. Product content and care updates remain owner-managed.

## Business rules

- Prices are QAR. Product price zero means **Price coming soon**, not out of stock, and is not orderable.
- Payment methods are Cash on Delivery and manual Fawran/account transfer. A transfer reference does not verify payment.
- Free delivery applies at QAR 150 or more, including exactly QAR 150. Below QAR 150 the fee remains owner-confirmed. Outdoor surcharges are additive and remain an independent confirmation gate.
- Keep Rare and Exotic Plants under Indoor Plants. Seasonal is a child of Outdoor Plants. Preserve all existing product assignments and catalogue data.
- Review pathways stay independent: secure verified order-level invitations after delivery, and admin-entered manual Customer Stories with persisted customer publication permission. Manual stories are never verified purchases.
- Keep optional customer email, COD/Fawran, Qatar delivery rules, order audit, notification outbox, retry protections and the existing Vercel scheduled worker.

## Hosting and release controls

- Vercel remains the currently serving production path. No new production or preview deployments are authorized; the owner must disable automatic production and preview Git deployments/hooks in Vercel settings. Keep the current deployment and worker until an approved replacement and scheduler are validated.
- Render is staging only. Use `qleaves-staging-web` and `qleaves-staging-api`, manual deployment, and separately provisioned staging credentials. Do not claim Render is production-ready or run its worker against production.
- Never run live SQL migrations, imports, production data changes, DNS changes, dashboard updates or deployments without explicit owner approval. Never expose secrets in Vite variables. Do not run catalogue imports as unrelated work.
- Do not commit or push without owner approval.

## Local verification

Run from the repository root using the locked npm dependencies:

~~~powershell
npm test
npm run typecheck
npm run typecheck:tools -w @qleaves/api
npm run typecheck:e2e -w @qleaves/web
npm run build
~~~

Use disposable PostgreSQL fixtures for database tests. Never point tests at production.
