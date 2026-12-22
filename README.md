# QLeaves

React storefront and Node.js/Express API for QLeaves Qatar.

Start with the [single project record](PROJECT_RECORD.md): current requirements, history, verification, security and the final C2 release procedure. Technical setup guides are linked there. Do not seed or baseline the live database.

## Run locally

Requirements: Node.js 24 and npm.

```bash
npm ci
npm run setup
```

`setup` launches a fresh disposable PostgreSQL 17 demo and both development servers. Its random demo admin password is printed locally. The cluster and its demo edits are temporary; do not use this as a persistent catalogue. The storefront is at `http://localhost:5173`, API at `http://localhost:3000`. For persistent private data use the [private local copy procedure](docs/deployment/local-production-copy.md) and its guarded preview. Never run ordinary development with production credentials. The API uses direct parameterised `pg` queries; no database client-generation step is part of the build.

## Qatar storefront setup

The admin dashboard stores the business registration and license identifiers, registered address, and customer-service contacts. Delivery is available. The internal order workflow requires confirmation of the delivery amount before payment is recorded.

The site supports Arabic and English and uses `https://qleaves.qa` as its canonical domain. A deployment owner must verify domain registration and valid HTTPS. Payment options are Cash on Delivery and manual Account Transfer; the application does not automatically verify bank payments. Website changes do not establish regulatory compliance; confirm licensing, agricultural requirements, disclosures, and policy wording with official Qatar authorities or a qualified adviser.

## Deploy

Vercel and Supabase setup, environment variables, database initialization,
custom-domain/DNS setup, and deployment health checks are documented in
[`docs/deployment/vercel-supabase.md`](docs/deployment/vercel-supabase.md).

## Verify

```bash
npm test
npm run test:pg -w @qleaves/api
npm run typecheck
npm run build
```

`npm test` runs the frontend and all API tests. The API suite uses a disposable PostgreSQL 17 cluster and the project-managed PostgreSQL SQL migration runner. `npm run test:pg -w @qleaves/api` runs the focused PostgreSQL regression subset. Browser tests start a separate disposable cluster and simulated providers.

Additional read-only TypeScript audits:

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

The Vercel build verifies all 24 project-managed PostgreSQL migrations against the database migration ledger and stops if any migration is missing or has a different checksum. For destructive
migrations, rehearse on a disposable database, verify backups and plan a
coordinated application/database cutover before applying the migration.

## SEO implementation

Initial route metadata is rendered by `apps/api/src/modules/seo/page-metadata.ts` before the storefront JavaScript loads. Keep its shared page copy in `apps/api/src/lib/public-page-seo.ts` synchronized through imports in the web pages. Product schemas use public product data and published reviews only; offers require ordering to be enabled and a positive saved price. Never infer stock, ratings or prices. Category indexing requires an active category tree, published products and collection copy. The `test-test` article remains directly reachable but is noindexed and excluded from public listings and the sitemap. See [SEO decisions](docs/seo/SEO_DECISIONS.md).
