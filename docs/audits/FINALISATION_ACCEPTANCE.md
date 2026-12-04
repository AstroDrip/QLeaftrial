# QLeaves local acceptance

**NOT READY — BLOCKERS REMAIN.** This pass is local by agreement. No staging or production resources were created or changed. The Vercel configuration and serverless entry are unchanged.

## A. Executive summary and B. original defects

A direct product visit previously bypassed the public catalogue. A live detail request failure could hide a product that was already in the saved snapshot. Homepage shelves reserved an empty desktop track when there were fewer cards than CSS auto-fill tracks. Product cards used two image ratios and omitted the action slot for unpriced cards, creating uneven rows. Category rail autoplay changed snapping and began its write in one frame. The added browser assertion detects an autoplay sequence that never advances. The existing report provides the baseline and detail. [Audit](FINALISATION_AUDIT.md), [connectivity investigation](QATAR_CONNECTIVITY_INVESTIGATION.md)

## C. Changes made

Product detail now renders a saved product during live failures, retries with backoff, and treats a live 404 as authoritative. Catalogue reads share one query and preserve the freshest data. Product cards use a consistent media box and action row. Home shelves collapse empty tracks. Mobile admin filter layouts use bounded grids. Phone validation now requires a plausible digit count and WhatsApp normalizes Arabic numerals. WhatsApp generation distinguishes payment and fulfilment and performs a fresh order read when staff click to send.

## D. Qatar connectivity

The public site, static catalogue, API and product images worked from this workspace in a read-only probe. The customer symptom was reproduced as an application failure with simulated API errors. Qatar ISP and historical server or database causes are still open. See the diagnostic procedure in the connectivity investigation.

## E. Fawran

Separate checkout method with a configuration gate, optional transfer reference, administrator verification and recorded refund follow-up on paid decline. Orders below 150 QAR are submitted before transfer and wait for the final amount. Staff are responsible for independently confirming receipt and handling refunds. Merchant details and live transfer checks are outstanding. [Fawran workflow](FAWRAN_WORKFLOW.md)

## F. Render readiness and J. release instructions

The schema-validated Blueprint describes one same-origin web service and separate outbox and storage cron tasks. It retains external Supabase and provider integrations. The local standalone test covers HTML deep links, API errors, headers and legacy media. The release runbook describes staging setup, migrations, backups and rollback. [Render runbook](../deployment/RENDER_DEPLOYMENT.md)

## G. Security

React Router and cross-spawn were updated within supported major versions. The post-change production audit reports four high findings in the Prisma CLI dependency chain. The full audit also flags test toolchain dependencies. No blanket major upgrade was applied. Cloud cookie, CSP, upload and secret checks require staging. [Security audit](SECURITY_AUDIT.md)

## H. Local test evidence

| Check | Result |
| --- | --- |
| Web Vitest, Node 24 | 317 passed in 56 files |
| SQLite API full run, Node 24 | 290 passed in 44 files before subsequent standalone test and follow-up changes |
| SQLite API targeted rerun | 21 passed covering order integrity, concurrency, readiness, store settings and standalone routes |
| Final order and standalone checks | All 9 order-integrity tests passed, including private reference handling and idempotency. The standalone route and legacy-image check also passed. |
| PostgreSQL rerun | 11 passed in four files, including all 14 migrations, concurrency and backup restore |
| SQLite migration replay | 24 scripts applied in order, integrity check OK |
| TypeScript, Prisma and builds | Both clients generated, builds run locally, TypeScript passed, Vercel config smoke passed |
| Playwright initial suite | 76 passed, two manual-retry cases timed out because automatic recovery completed before the test click |
| Playwright targeted rerun | 22 passed and 10 project-width combinations skipped by design. Both device projects passed manual Fawran and all five product-recovery scenarios. |
| Playwright responsive screenshots | 10 passed and 10 project-width combinations skipped by design. See apps/web/test-results/finalisation-visual for screenshots taken after visible photos loaded. The Arabic 390 px and 1920 px shelf screenshots were inspected. |

Playwright used local Chrome, a throwaway SQLite API, fake email and in-memory storage. Traces and screenshots are in apps/web/test-results/finalisation and apps/web/test-results/finalisation-target. No actual payment or email was sent. Playback was exercised, and the slideshow interval and crossfade timing were preserved.

Reproduction commands from the repository root, using Node 24 and with both Prisma clients generated:

```sh
npm run prisma:generate -w @qleaves/api
npm run typecheck
npm run build
npm run verify:vercel-config
npm test -w @qleaves/web
npm test -w @qleaves/api
npm run test:pg -w @qleaves/api
npm run test:e2e -w @qleaves/web -- --trace retain-on-failure
npm audit --omit=dev
```

The ten measured viewport widths were 320, 375, 390, 430, 768, 1024, 1280, 1440, 1600 and 1920 px. The shelf geometry was checked in both languages, using touch emulation through 768 px and a desktop context above that. The earlier full run also exercised Chrome map interactions, checkout recovery after a dropped response, provider timeout, invoice printing, media replacement and admin paging.

## I. Outstanding work and K. release gate

- Provision an isolated Render and Supabase staging environment when authorised. Verify HTTPS, storage, Resend, Sheets, cron, restart and the full browser acceptance suite against that URL. The service region and compute billing need owner review.
- Confirm the Qatar network incident with the affected device and redacted measurements. Standalone Render hosting is prepared independently of this investigation.
- Verify the bank and merchant receiving identifier before enabling Fawran. Rehearse approved transfer reconciliation and refund follow-up.
- Resolve or explicitly accept the remaining dependency audit findings. Full degraded-network, accessibility and deployed-device review remain open. Production deployment and DNS require explicit approval.
