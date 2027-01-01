# Render deployment

Render is a separately hosted QLeaves environment. It is not automatically
the production website and has no production custom domain.

The owner controls which Supabase project the Render services use.
A separate staging Supabase project is optional, not mandatory.

## Source configuration

The Blueprint contains two services:

- qleaves-staging-web: free Static Site.
- qleaves-staging-api: Node API in Singapore, 0.5c-512mb.

Both services use manual deployment. Automatic deployments are disabled.
The Static Site rewrites API and page requests to the API service.
No production custom domains are configured.

The services retain their staging origins and noindex headers.

## Database configuration

The database target is owner-selected.

The following variables must all identify the same Supabase project:

- SUPABASE_URL
- DATABASE_URL
- DIRECT_URL

The owner may select the existing live QLeaves Supabase project or a
separately provisioned staging project.

When the live project is selected, Render database operations affect
the actual live QLeaves data. Orders, reviews and administrative
changes made through Render are not isolated from production.

The deployment verifier checks that the Supabase URL and PostgreSQL
connection strings identify the same project. It does not require a
separate staging project reference.

The database migration check is read-only. It never applies migrations.
All required migrations and security checks must pass before deployment.

## Other integrations

Production email, Google Sheets, Fawran and worker credentials remain
separate configuration decisions. Do not enable these integrations on
Render unless the owner explicitly authorizes them.

The API's Supabase Storage access must be configured consistently with
the selected Supabase project. Keep privileged Supabase keys on the API
service only, never on the Static Site.

No Render cron or worker is configured. The existing Vercel scheduled
worker remains the production executor until an independently approved
replacement is available.

## Deployment procedure

1. Configure the selected Supabase project credentials on both Render
   services.
2. Confirm that all three database URL variables identify the same project.
3. Confirm the API-only secrets and database certificate are configured.
4. Run the migration and security checks.
5. Deploy manually.
6. Verify the website, API, catalogue, images, checkout and admin
   functionality.

Render deployments remain manual. No DNS changes or production cutover
are implied by deploying these services.

## Vercel deployment freeze

The owner must disable automatic production deployments, preview
deployments and Git deployment hooks in Vercel settings.

Keep the currently serving Vercel deployment, qleaves.qa routing and
scheduled worker in place until the replacement has been validated
and the owner approves cutover.