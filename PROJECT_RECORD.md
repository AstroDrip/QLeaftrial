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

- Keep Rare and Exotic Plants under Indoor Plants. Seasonal is a child of Outdoor Plants. Preserve all existing product assignments and catalogue data.
- Review pathways stay independent: secure verified order-level invitations after delivery, and admin-entered manual Customer Stories with persisted customer publication permission. Manual stories are never verified purchases.
- Keep optional customer email, COD/Fawran, Qatar delivery rules, order audit, notification outbox, retry protections and the existing Vercel scheduled worker.

## Hosting and release controls

- Vercel remains the currently serving production path until an approved
  replacement and cutover.
- No new production or preview Vercel deployments are authorized.
  The owner must disable automatic production and preview deployments
  and Git hooks in Vercel settings.
- Render is a separately hosted QLeaves environment with separate
  website and API services.
- Render uses separate staging website and API services.
- Both Render services automatically deploy on commits pushed to the linked main branch.
- The Render database target is owner-selected; a separate Supabase staging project is optional.
- When using the existing live Supabase project, Render operations affect real QLeaves data.
- No production custom domains or production cutover are implied by these deployments.
- The Render database target is owner-selected. A separate Supabase
  staging project is optional, not mandatory.
- SUPABASE_URL, DATABASE_URL and DIRECT_URL must identify the same
  Supabase project.
- When Render uses the existing live Supabase project, database
  operations through Render affect real QLeaves data.
- Production email, Google Sheets, Fawran and worker integrations
  remain separate owner-authorized configuration decisions.
- Never apply database migrations, alter production data, change DNS,
  or perform production cutover without explicit owner approval.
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
