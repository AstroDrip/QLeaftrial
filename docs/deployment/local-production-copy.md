# Private persistent local PostgreSQL copy

Use a previously verified QLeaves application backup, not a live connection string. This workflow creates a new private PostgreSQL cluster, restores the reviewed schema and records, and applies only the explicitly supported pending suffix through `9n_review_invitation_security`. The current source tree has 24 ordered PostgreSQL SQL migrations and verifies the migration prefix by name and SHA-256 checksum in `qleaves_schema_migrations`. It compares all retained records while allowing only the reviewed changes in migrations `9i` through `9n`; this includes the older inventory/product-field changes and creation of the customer review-invitation tables. A backup made before the separate migration-ledger rename must first be copied and converted with the one-time `convert-legacy-backup.mjs` helper supplied with the cleanup patch. Keep the original backup unchanged. An already-current backup requires no upgrade.

From `apps/api` in PowerShell:

```powershell
$backup = "$env:USERPROFILE\QLeaves-Private-Backups\qleaves-live-2026-12-11-002724.json.gz"
npx --no-install tsx scripts/backup.ts local-copy "$backup"
```

Close other local PostgreSQL processes using port 54349 first. The command creates a unique `qleaves-local-*` folder under `QLeaves-Private-Backups`, prints its path on success, and stops the database while retaining the cluster on disk. The original gzip is not changed. On failure, the incomplete directory is retained without a success marker; do not start it. Keep the whole directory private; it includes business data, copied account/session records and a generated local database password. It is not encrypted by this command. Ensure the Windows directory is restricted to your user and trusted administrators.

To start the completed copy later, substitute the exact path printed by the preceding command:

```powershell
npx --no-install tsx scripts/backup.ts local-start "C:\Users\HP\QLeaves-Private-Backups\qleaves-local-REPLACE_WITH_PRINTED_SUFFIX"
```

This starts PostgreSQL only on the local loopback interface, port 54349, database `qleaves_restore`; Ctrl+C stops it. The private marker contains the generated local password. Never copy this marker, the database folder or the backup into Git. Do not expose the database to other computers. Do not use production Supabase keys or URLs here.

This is a database-only rehearsal; it does not launch the application or modify `.env`. A separate isolated app configuration must disable production email, Sheets, Storage mutation, cron and other external integrations and replace copied authentication/session data before interactive testing. Existing media URLs may still refer to production Storage; never use production credentials to edit them from a local copy. The export covers public application tables only, not Storage files, all schema objects, RLS policies, or other Supabase-managed schemas.

Do not run seed/import/reset, `supabase:deploy`, or any other production migration as part of this procedure.

## Isolated interactive preview (after verifying the new launcher)

From the repository root, run the normal local `npm run build` (not `vercel-build`, `setup`, or a catalogue import). Close any earlier local database process and then from `apps/api` run:

```powershell
npx --no-install tsx scripts/backup.ts local-preview "$env:USERPROFILE\QLeaves-Private-Backups\qleaves-local-REPLACE_WITH_PRINTED_SUFFIX"
```

This starts the verified cluster and the built storefront/API on `http://127.0.0.1:54350` only. Use exactly that address, preferably in a fresh private browser window. The launcher does not load `server.ts` or its `.env`; it sets both database URLs to the verified local cluster, clears the current email, Sheets, Storage, cron and transfer-recipient settings, refuses outbound server HTTP, and checks browser host/origin. Existing public Supabase images can still be displayed; authenticated Storage reads and writes are unavailable in this mode. The browser may still expose external links; do not open/send real WhatsApp messages, payment or support links. Do not enter real customer details for test orders. The built public fallback can be older than the copy until the local API answers. The preview is not a Storage or live network acceptance test.

At each launch it replaces the copied admin password hashes with fresh random credentials and deletes copied sessions in the local database only. One temporary password for the oldest admin is printed in the terminal; do not redirect or share that output. Admin identities and audit links are retained. This deliberately changes the local copy's authentication records, so it is no longer an exact snapshot; keep the original gzip unchanged. All other interactive edits persist locally. Ctrl+C stops the preview and database. Never copy its test changes back to production. If launch fails, stop it and investigate; do not fall back to a production connection.

Smoke checks: open `/api/v1/ready` (current schema), check products in the shop, sign in with the printed local password at `/admin/login`, check four order tabs, verify Google Sheets is not configured and Account Transfer recipient settings are absent, then sign out and stop with Ctrl+C. The cron endpoint must reject unauthenticated requests. Photograph upload is intentionally unavailable; isolated Storage stand-in tests and approved production verification cover that workflow.
