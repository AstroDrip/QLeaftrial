# Independent Render staging reference

Batch D is deferred. This is the existing combined-service staging blueprint, not a completed independent static-site/API architecture. See [project record](../../PROJECT_RECORD.md). Do not deploy against the live database or attach DNS in Batch C.

The Blueprint keeps the prebuilt Vite SPA and Express API on one HTTPS Web Service. This preserves relative /api calls, admin cookies and same-origin protection without a public cross-origin proxy. The standalone entry listens on Render PORT, serves direct SPA routes and assets, returns an API 404 for unknown API routes and drains HTTP and background work at shutdown. Vercel continues to use its existing entry point. No Render database or persistent disk is created. Singapore is a proposed staging region, subject to measuring latency against the isolated Supabase project.

## Provision staging

1. Connect the repository in Render and select a staging branch that does not auto-deploy the Vercel demo. Review the [Blueprint specification](https://render.com/docs/blueprint-spec), validate render.yaml and confirm service names, region and charges before creating resources.
2. Use a separate Supabase PostgreSQL project and bucket. Verify the project references and connection endpoints. Set QLEAVES_DATABASE_CA to the staging Supabase CA PEM contents. Set DATABASE_URL to the transaction pooler URL and DIRECT_URL to the direct or session connection used for migration commands. Keep DB_POOL_MAX low until there are measured connection requirements.
3. Supply PUBLIC_SITE_URL and ALLOWED_ORIGINS with the exact Render HTTPS origin. QLEAVES_WEB_DIST configures the static output. Render supplies PORT. The Blueprint generates RATE_LIMIT_SALT and a shared staging CRON_SECRET. Enter the same staging HTTPS origin as QLEAVES_WORKER_URL for both cron jobs.
4. Set SUPABASE_URL, SUPABASE_PRODUCT_IMAGE_BUCKET and SUPABASE_SECRET_KEY to staging values. Provision a dedicated private Google Sheet and grant Editor access to the staging service account. Set GOOGLE_SHEETS_ID, GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY and optional GOOGLE_SHEETS_TAB. For Resend, use EMAIL_PROVIDER_API_KEY, verified EMAIL_FROM and an approved staging ORDER_NOTIFICATION_EMAIL. Production recipient intent is qleaves.qa@gmail.com. Check the actual provider and dashboard after approval. Do not put service secrets in VITE variables.
5. Set FAWRAN_RECIPIENT_NAME and FAWRAN_RECIPIENT_IDENTIFIER only for merchant-approved public receiving details. Keep them absent for general staging or use explicit fixture values in isolated automated tests. Never use banking login credentials.

## Build, migrations and backup

- Before building, verify the exact destination and run npm run supabase:status. Apply versioned migrations with npm run supabase:deploy only to the confirmed staging project. Generate clients with npm run prisma:generate -w @qleaves/api. Fresh staging may need a controlled seed and catalogue import with a temporary operator-supplied admin password. See [the Supabase runbook](vercel-supabase.md).
- The web build installs from the lockfile, checks migration status, requires a fresh static catalogue and builds both workspaces. It reads staging data during build. New catalogue snapshots ship with releases, while the live catalogue supplies newer edits. The start command is node apps/api/dist/server.js from the repository root.
- Backup with npx tsx apps/api/scripts/backup.ts export PATH.json.gz from a trusted workstation using the confirmed BACKUP_DATABASE_URL. Keep the file in encrypted, access-controlled storage. Rehearse restore with npx tsx apps/api/scripts/backup.ts drill PATH.json.gz. Never persist the only backup on service or cron disk.
- Before any future production migration, export and rehearse restoration, inspect affected rows for data migrations, and get approval. A code rollback does not revert SQL data changes.

## Verify and operate

- Confirm /api/v1/health and /api/v1/ready, catalogue JSON, CSS/JavaScript, and direct visits to /, /shop, /plants/dieffenbachia-upright and /admin. Verify API errors retain JSON and missing assets return 404. Check TLS and admin cookie flags in Chrome.
- The outbox cron runs every five minutes. The storage-only cron runs at 03:00 UTC. Start one approved run of each, check status and logs, and verify a clean staging restart. The jobs reuse the authenticated internal worker endpoint. Do not point either origin at the Vercel demo or add a second scheduler to the staging database.
- Run live staging browser flows with synthetic data for orders, Account Transfer (internal FAWRAN), COD, map, invoices, admin login/logout, upload and replacement, Resend delivery and Sheets retries. Keep the complete trace private. Compare app, database and provider logs by request ID.
- To roll back, pause the staging cron jobs, return the services to the last approved working commit, verify readiness and direct routes, and resume the jobs. After any Fawran order exists, choose a rollback build whose Prisma client understands the FAWRAN enum. Older builds can fail reading those rows. Investigate database migration failures separately. Production domain attachment, DNS, migration and release all require explicit approval.
- The staging Blueprint sends noindex headers. Remove QLEAVES_STAGING only in the separate, approved production environment. Verify the final HTTPS hostname and any canonical and sitemap changes before connecting DNS.
