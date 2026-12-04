# QLeaves production release handoff

The repository contains both user briefs and the completed local changes. See the [continuation verification](CONTINUATION_VERIFICATION.md) for the order, inventory, payment, invoice, gallery, responsive and reliability changes, and the [photo coverage audit](../catalogue/launch-photo-coverage.md) for the current gallery counts and priced listings that would benefit from a second photo.

## Release and data checks

- The current Qatar domain and Vercel demo returned HTTP 200 for the storefront, health, readiness and catalogue. The launch catalogue had 117 published products, including 27 priced products. All had at least one verified photo.
- The configured PostgreSQL migration history lacks `9d_manual_fawran` and `9e_reseller_inventory`. The build now stops if the required migrations are absent or the migration history cannot be read. This behavior was verified with the actual migration history using read-only access, and simulated against an unreachable local database. There are no changes to Vercel routing, DNS or environment settings.
- PostgreSQL migration, concurrent order, admin paging and backup/restore tests passed on a temporary database. Use the [Render runbook](../deployment/RENDER_DEPLOYMENT.md) for the deployment, credential and rollback sequence.

## Test results

| Suite | Result |
| --- | --- |
| Frontend unit and component | 317 passed. |
| SQLite API | The full run passed 294 of 295. The remaining test still expected a delivered, paid order to become unpaid. Its assertion now checks the final-payment conflict and confirms the synced row stays intact. All 20 Sheets tests passed on rerun. |
| PostgreSQL | 11 passed, including migrations, order races and a database backup/restore drill. |
| Compilation | API, web and Vercel TypeScript checks, production builds and the Vercel configuration smoke check passed. |
| Full Playwright | 95 passed, one failed, ten duplicate device/viewport combinations skipped intentionally. The failure exposed a long Arabic payment verification line that expanded the order header. Its layout now wraps inside the card, with a dedicated 320px verification in the Fawran journey. |
| Final Playwright recheck | All six checks passed on the rebuilt storefront, covering the Fawran payment workflow and 320px Arabic order card, admin filters in both languages at all ten target widths, and selected Arabic invoice printing on phone and desktop. |

## Remaining live checks

| Gate | Evidence and remaining work |
| --- | --- |
| Render and PostgreSQL | Provision or identify isolated staging. Rehearse the migrations and backup/restore with staging resources. Obtain explicit authorization for the target production backup, the migrations and the rollout. |
| Supabase Storage | The locally configured Storage hostname did not resolve. The configured database's project host resolves, the two project URLs differ, and the configured bucket name does not exist in the database project. Confirm the intended Storage project and correct its URL, project key and bucket as a set. Verify upload, replacement, public retrieval and cleanup in staging. |
| Google Sheets | The configured service account could read spreadsheet metadata. The automated tests use a fake provider and check idempotency. Test a controlled row write in the staging sheet. |
| Resend | The configured key is restricted from reading domain metadata. Local send, retry and deduplication tests use a fake provider. Confirm the verified sender in the dashboard and approve a controlled inbox test and scheduler run. |
| Fawran | Merchant recipient name and identifier are absent from the local configuration. Add the shop's verified details before enabling Fawran on the live storefront. |
| Catalogue pricing | 90 published listings are unpriced and have ordering disabled. Add verified prices before expecting those listings to accept customer orders. |
| Security and Qatar access | The production dependency audit reports four related high findings in the Prisma CLI chain. A major-version migration and full compatibility checks are still needed. Verify deployed cookies, CSP and health and collect an actual Qatar ISP probe. |

No order, product, stock, price, photograph, accounting row or email was written to an external provider during this pass.
