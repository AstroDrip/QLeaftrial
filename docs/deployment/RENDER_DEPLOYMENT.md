# Render staging deployment

Render is a staging workstream only. It is not the production host and must not receive production database, Storage, email, Google Sheets, Fawran or worker credentials. Do not create services or deploy without owner approval.

## Source configuration

The Blueprint retains `qleaves-staging-web` (free Static Site) and `qleaves-staging-api` (Node API, Singapore, `0.5c-512mb`). Both have `autoDeployTrigger: off`. The Static Site rewrites `/api/*`, sitemap and page routes to the staging API hostname and has no custom domains. The Static Site and API responses carry `X-Robots-Tag: noindex, nofollow`.

Both build and start commands run `scripts/verify-render-staging.mjs`. It requires explicit staging mode, distinct staging web/API origins, a separately provisioned 20-character staging Supabase project reference, a distinct live project reference for comparison, and credentials matching the staging reference. Static catalogue generation fails closed until an owner supplies staging database settings. The build only checks migration state and reads catalogue data; it never applies migrations. The new `9u_manual_customer_story_consent` migration must be reviewed and applied to the isolated staging database before its read-only migration check can pass. Do not point it at production as a fallback.

The API health check is `/api/v1/ready`. No Render cron or worker is configured. The existing Vercel scheduled worker remains the production executor for notification, Sheets and review invitation jobs until an independently approved and tested replacement exists.

## Before an owner-approved staging deployment

1. Provision a separate staging Supabase project and staging-only Storage buckets/keys.
2. Set the staging and live project references in Render. Set `SUPABASE_URL`, `DATABASE_URL` and `DIRECT_URL` only to the staging project. For the API, provide staging-only service keys and a new random `RATE_LIMIT_SALT`.
3. Do not provide production email, Sheets, payment recipient, worker or customer data credentials. Keep `QLEAVES_WORKER_URL` unset.
4. Review the staging deployment and verify noindex, API rewrites, metadata routes, static assets and missing-file 404 behaviour before any use.

No dashboard values, service creation, database migration, DNS change or deployment was performed for this source change.

## Vercel deployment freeze

The owner must disable automatic production deployments, preview deployments and Git deployment hooks in Vercel settings. A source change cannot guarantee those external controls. Keep the currently serving Vercel deployment, `qleaves.qa` routing and scheduled worker in place until the replacement and scheduler have passed review and the owner approves cutover.
