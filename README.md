# QLeaves

React storefront and Node.js/Express API for QLeaves Qatar.

Start with the [single project record](PROJECT_RECORD.md): current requirements, history, verification, security and the final C2 release procedure. Technical setup guides are linked there. Do not seed or baseline the live database.

## Run locally

Requirements: Node.js 24 and npm.

```bash
npm ci
# Local SQLite only; never run setup with production credentials.
npm run setup
npm run dev
```

Open `http://localhost:5173`. The API runs on `http://localhost:3000` and Vite proxies `/api` requests to it. Admin sign-in is at `http://localhost:5173/admin/login`; the temporary local password is stored only in the SQLite development seed. PostgreSQL production seeding requires an operator-supplied password.

The default local database is SQLite at `apps/api/prisma/dev.db`. Product edits in the admin screen are written to that database immediately. Stock is no longer an application feature. Use the [private local copy procedure](docs/deployment/local-production-copy.md) to rehearse against a verified production snapshot, rather than pointing local development at production. The same guide describes the isolated `local-preview` launcher; never run ordinary `npm run dev` with production credentials.

## Qatar storefront setup

The admin dashboard stores the business registration and license identifiers, registered address, and customer-service contacts. Delivery is available. The internal order workflow requires confirmation of the delivery amount before payment is recorded.

The site supports Arabic and English and uses `https://qleaves.qa` as its canonical domain. A deployment owner must verify domain registration and valid HTTPS. Payment options are Cash on Delivery and manual Account Transfer; the application does not automatically verify bank payments. Website changes do not establish regulatory compliance; confirm licensing, agricultural requirements, disclosures, and policy wording with official Qatar authorities or a qualified adviser.

## Deploy

Vercel and Supabase setup, environment variables, database initialization,
custom-domain/DNS setup, and deployment health checks are documented in
[`docs/deployment/vercel-supabase.md`](docs/deployment/vercel-supabase.md).

## Verify

```bash
npm run prisma:generate -w @qleaves/api
npm test
npm run test:pg -w @qleaves/api
npm run typecheck
npm run build
```

`npm test` runs on SQLite. `npm run test:pg -w @qleaves/api` starts a throwaway local PostgreSQL 17 (the
`embedded-postgres` development package; no account, nothing leaves the machine), applies the production
migrations to it, and runs the order transaction, concurrency and idempotency tests that SQLite cannot show.

Additional read-only TypeScript audits (after generating both Prisma clients):

```bash
npm run typecheck:tools -w @qleaves/api
npm run typecheck:e2e -w @qleaves/web
```

These audits include the scripts and test sources that the normal application
build does not check. They are separate from the production build; resolve any
reported diagnostics before promoting them to mandatory release checks.

The old `publish-demo-drafts.ts` and `move-database.ts` one-off utilities are
retired. Do not invent demo prices or restore inventory. For database backup and
local restoration drills use `apps/api/scripts/backup.ts` (export and drill);
Storage objects require their own backup. The historical recovery SQL, manifests
and migrations are retained and must not be rewritten or run against an
incompatible schema. Render hosting changes retain Supabase rather than copying
production data to a new database.

The Vercel build checks that every PostgreSQL migration in `apps/api/prisma/postgresql/migrations` is already
applied to the production database and stops if one is missing. For destructive
migrations, rehearse on a disposable database, verify backups and plan a
coordinated application/database cutover before applying the migration.
