# QLeaves

React storefront and Node.js/Express API for QLeaves Qatar.

Release 1 implementation, verified checks and remaining owner inputs: [project status](PROJECT_STATUS_AND_CHANGELOG.md). Production category migration and deployment require explicit approval; see the [operator checklist](docs/deployment/operator-checklist.md).

## Run locally

Requirements: Node.js 24 and npm.

```bash
npm install
npm run setup
npm run dev
```

Open `http://localhost:5173`. The API runs on `http://localhost:3000` and Vite proxies `/api` requests to it. Admin sign-in is at `http://localhost:5173/admin/login`; the temporary local password is stored only in the SQLite development seed. PostgreSQL production seeding requires an operator-supplied password.

The default local database is SQLite at `apps/api/prisma/dev.db`. Product price and stock edits in the admin screen are written to that database immediately.

## Qatar storefront setup

The admin dashboard stores the business registration and license identifiers, registered address, and customer-service contacts. For every new order, the team confirms the delivery charge with the customer after checkout.

The site supports Arabic and English and uses `https://qleaves.qa` as its canonical domain. A deployment owner must verify domain registration and valid HTTPS. The current payment-link option does not integrate or verify a Qatar-licensed payment gateway; arrange and validate a compliant provider separately. Website changes do not establish regulatory compliance; confirm licensing, agricultural requirements, disclosures, and policy wording with official Qatar authorities or a qualified adviser.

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

The Vercel build checks that every PostgreSQL migration in `apps/api/prisma/postgresql/migrations` is already
applied to the production database and stops if one is missing. Apply a new migration before pushing the code that
needs it.
