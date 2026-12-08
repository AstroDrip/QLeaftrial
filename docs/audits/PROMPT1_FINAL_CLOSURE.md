# Prompt 1 final closure — 2026-12-08

Local implementation and regression evidence. No release, production migration or production write was performed. Physical iPhone Safari remains unverified.

## 1. Starting Git state

Branch `main`, commit `c580a56`, matching locally tracked `origin/main`. No remote fetch was needed. The pre-existing untracked `export-qleaves-products.py` belongs to the user and was left untouched.

## 2. Work already completed

Reviewed MASTER_PROMPT, PROMPT1_FINAL_EDITOR_REVIEW, RELEASE1_CLOSURE, FINALISATION_AUDIT, FINALISATION_ACCEPTANCE, FINALISATION_TEST_MATRIX, CONTINUATION_VERIFICATION and CATEGORY_RECONCILIATION_PLAN_2026-12-06 under docs/audits. Existing category reconciliation, recovered catalogue, stock guards, blog publishing/privacy, admin save safeguards, expanded bilingual Services and storage verification were retained. Historical 124-product/280-media and delivery-threshold instructions are superseded by recovery records and subsequent owner decisions.

## 3. New implementation

Cards now reveal existing localized description excerpts and verified placement/space labels on hover, keyboard focus or touch hold. List DTOs, catalogue conversion and homepage bootstrap supply that data; hovering makes no product-detail request. Fresh product navigation resets scroll; history restores positions after asynchronous content can accommodate them. Filters preserve position and pagination retains smooth scrolling. A discovered menu-focus race was also fixed: opening focus now runs with the committed menu layout rather than a delayed callback that could steal focus after Escape.

## 4. Exact changed files

```text
apps/api/src/lib/home-bootstrap.ts
apps/api/src/lib/product-excerpt.ts
apps/api/src/modules/products/product.schemas.ts
apps/api/src/modules/products/product.service.ts
apps/api/tests/home-bootstrap.test.ts
apps/api/tests/products.test.ts
apps/web/bootstrap/home-fallback.json
apps/web/src/components/Layout.tsx
apps/web/src/components/SiteHeader.tsx
apps/web/src/components/StorefrontScrollRestoration.tsx
apps/web/src/components/StorefrontScrollRestoration.test.tsx
apps/web/src/features/catalog/CatalogPage.tsx
apps/web/src/features/catalog/ProductCard.tsx
apps/web/src/features/catalog/ProductCard.test.tsx
apps/web/src/features/catalog/use-card-details.ts
apps/web/src/features/catalog/catalogue-fallback.test.tsx
apps/web/src/features/catalog/catalogue-view.ts
apps/web/src/features/catalog/product-types.ts
apps/web/src/features/home/HomeShelves.test.tsx
apps/web/src/styles/global.css
scripts/verify-prompt1-closure.mjs
scripts/release1-visual.mjs
docs/audits/PROMPT1_CLOSURE_STATUS.md
docs/audits/PROMPT1_FINAL_CLOSURE.md
```

The committed home fallback was refreshed through a public GET: 123 public products, 16 selected shelf candidates, all stock zero. Ignored local catalogue/bootstrap files contain isolated QA fixtures and are not release artifacts. No Prisma model, migration, product record, media association, publication state or Vercel configuration changed.

## 5. Desktop hover

Translucent panel is positioned over the photo, outside normal card layout, with pointer events disabled. Names and cart actions remain unobstructed; photo crossfade remains enabled. Eight card component tests cover interaction paths. Native mouse checks confirm opening, closing, unchanged card height and no individual product-detail request. Mobile/desktop EN/AR overlay screenshots were inspected.

## 6. Mobile hold

450 ms hold threshold; movement over 10 px cancels. Release hides details and consumes the hold's click; a subsequent ordinary tap still navigates. No touch-move preventDefault is used. Pointer cancellation, context-menu suppression, keyboard Escape and independent cart controls have component coverage. Actual Chromium touch emulation confirms hold, release, cancellation and short-tap navigation. This is not an iPhone Safari certification.

## 7. Scroll restoration

The custom Layout component uses public router location keys and POP semantics, session-scoped positions, ResizeObserver readiness, a 15-second bound and cancellation when the visitor takes control. It stops after restoration; later refreshes do not keep moving the page. Installed React Router 7.18.5 stock ScrollRestoration restores when router loaders finish; this application's React Query/lazy content arrives afterward and can otherwise clamp the saved position to a loading screen. That is why custom readiness coordination is retained.

Five component tests pass, including delayed height and interruption. Native checks pass for shop-to-product, related-product navigation, Back, Forward, sorting without a jump and pagination reaching the top. Existing pagination smooth behavior remains in CatalogPage.

## 8. Product grids

Native geometry checks cover home, shop and related-product grids at 320, 375, 390, 430, 768, 861, 1024, 1280, 1440 and 1920 in English and Arabic. All tested mobile grids through 768 have two columns, photos stay square and no page exceeds viewport width. Representative mobile/desktop screenshots supplement these assertions; DOM measurements are not presented as screenshot inspection of every combination.

## 9. Category rail

All ten widths in both languages have two columns below 1024 and three from 1024. Native EN/AR checks confirm autoplay advancement, explicit pause, keyboard movement and reduced-motion suppression. Twelve existing rail tests cover eased movement/rest, wrapping, manual scroll, hover/touch/focus holds, pause/resume and handing an active animation over to touch. No rail behavior was changed in this pass.

Final category-rail screenshots at 390 and 1440 were also inspected: two complete mobile cards and three complete desktop cards, with consistent gaps and no clipped resting card.

## 10. About alignment and content

About was included at all ten widths in both languages, including 320/390/768/1440/1920. No horizontal overflow. Representative 390 and 1440 EN/AR images were inspected: mobile stacking and desktop text/image alignment remain intact. Owner About copy and support/legal sections were not rewritten.

## 11. Blog, Services and admin regression

Existing native editor runner passed 25 checks: local draft creation, save, private preview, unsaved-change guard, publish/unpublish, plus 24 Services/blog/populated-editor width/language combinations. Its disposable article was removed and session logged out. Mobile Services and editor screenshots were inspected. Full web/API suites also cover admin product edits, image variants, blog privacy, stock/price guards, search/filtering, product care/gallery, cart and confirmation flows.

Native checkout checks in EN/AR at 390/1440 confirm Fawran reference display, reference clearing after switching through COD, Doha map-search selection and confirmed location. No order was submitted. Production Storage was not retested with writes; the previous successful scoped verification remains in PROMPT1_FINAL_EDITOR_REVIEW.md.

## 12. Exact test results

| Check | Result |
| --- | --- |
| `npm run test -w @qleaves/web -- --maxWorkers=2` | 351 passed, 61 files |
| Relevant API regression: products, home-bootstrap, home-shelves, order-integrity, delivery-charge, admin-products, admin-product-edits, blog, store-settings, product-image-storage | 73 passed, 10 files |
| Focused card/restoration/Layout/CatalogPage run | 30 passed |
| Focused API products/bootstrap run | 17 passed |
| Focused SiteHeader after race fix | 6 passed |
| `npm run typecheck` | Passed, including Vercel entry |
| `npm run build` | Passed |
| `npm run verify:vercel-config` | Passed |
| `node scripts/verify-prompt1-closure.mjs` initial matrix | 221 assertions; 80 route/language/width combinations |
| Final-build `CLOSURE_INTERACTIONS_ONLY=1 node scripts/verify-prompt1-closure.mjs` | 21 assertions passed |
| `node scripts/verify-prompt1-editor.mjs` | 25 checks passed |
| Final release1-visual EN/AR runs | 20 route/viewport combinations; four checkout interaction runs passed |

Focused runs overlap full-suite tests; do not add them together. Initial runs found stale category labels, a cart test selector mismatch and the menu focus race; these were corrected. A screenshot run timed out while loading off-screen images. The runner gained bounded viewport-only capture and passed on retry after old local QA tabs were closed. The existing MapLibre bundle-size warning and React act/Suspense test warning remain; neither is reported as an error-free log.

## 13. Visual evidence

Ignored local evidence: `test-results/prompt1-closure/results.json`, `interactions.json`, `test-results/prompt1-final/browser.json`, `test-results/release1/metrics-closure-en.json`, `metrics-closure-ar.json` and representative PNGs in the same directories. The fixture catalogue has 104 products; screenshot counts/prices are test data, not the production catalogue. Screenshots were taken after implementation and functional checks.

Six additional homepage-grid captures at 320/390/1440 in EN/AR passed; representative 320 English and 1440 Arabic images were inspected. An incomplete last desktop row is ordinary grid wrapping, not a reserved empty column.

## 14. Known limitations

No physical iPhone Safari run, production deployment or live post-deployment acceptance. Browser evidence uses native Edge CDP and isolated fixtures; no Playwright. Full product/stock/media totals were not re-queried from the production database in this pass. Last verified recovery baseline is 123 public products plus 69 private owner drafts and 278 associated media records; this pass has no production writes that could alter them. Ignored static QA fixtures must be regenerated through the normal release build before any future deployment.

## 15. Owner decisions still needed

Confirm stock before ordering can resume for zero-stock products; supply missing draft descriptions/prices/photos and publication decisions; resolve the two unidentified category assignments (QL025/QL038). Keep team-confirmed delivery charges for every order. These remain business-data dependencies, not permission to invent content or publish drafts.

## 16. Prompts 2 and 3

Neither started or declared complete. Their separately scoped requirements remain deferred. This closure covers the requested Prompt 1 interactions, restoration and regression work only.

## 17. Final Git and release state

Still on `main` at `c580a56`; the listed changes are local and uncommitted. No commit, push, deployment, production migration or production settings change. The user's untracked export script remains untouched. The three requested features are implemented and verified locally; release/device acceptance has the limitations above.
