# Reseller implementation ledger

Started 2026-12-08 on clean main at 263dd4d5d96808d848702317e670ba984b1f1a6a. Remote main checked with ls-remote and matches. No pull, merge, commit, push or deployment authorized. Caveman replaces the attachment's mistaken Kman reference. Existing no-Playwright preference remains; use native CDP for browser checks.

| Requirement | Initial state / decision |
| --- | --- |
| Prompt 1 hover, hold, history scroll, bilingual layouts | Implemented and previously verified; preserve |
| Reseller ordering without stock | Incomplete; old inventory restrictions superseded |
| Inventory removal | Incomplete across API, UI, schemas, fixtures and imports |
| Four-state order workflow | Incomplete; preparation/dispatch stages remain |
| Permanent eligible declined deletion | Already implemented; preserve paid/refund safeguards |
| Completed-order sales | Implemented, but aggregation by name must change to product ID |
| Catalogue | Recovery baseline 192 products, 123 public, 69 owner drafts, 278 media; owner approves all 69 in local publication plan, including 11 uncertain identities with review flags |
| Missing photographs | Incomplete; remove create-image requirement and misleading generic fallback |
| Payments, delivery, outbox, Sheets, costs | Preserve existing behavior; integration tests use mocks only |
| Botanical completion | Requires supported source-by-source reconciliation; uncertain identities remain flagged, no invented prices/photos |
| Forward migrations | Prepare both providers; old migrations immutable; verify isolated historical upgrade and backups before any drop |
| Production | Unchanged; future target verification, backup, migration/import/deployment each require explicit approval |

Work order: trace consumers; remove stock business logic and UI; simplify states/sales; prepare schema migrations and historical-fixture tests; reconcile/publish catalogue locally and support no-photo products; run focused then broad tests and native layout checks. Keep one ledger/report rather than overlapping audits.
