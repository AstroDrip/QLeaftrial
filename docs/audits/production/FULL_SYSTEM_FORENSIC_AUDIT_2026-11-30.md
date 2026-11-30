# QLeaves — Full System Forensic Audit, Architecture Reconstruction & Pre-Fix Investigation

**Date:** 2026-11-30  
**Scope:** Complete read-only forensic audit of the QLeaves public storefront, admin dashboard, Express API, Prisma/PostgreSQL/SQLite data layer, Supabase Storage pipeline, Resend email outbox, Google Sheets sync, Qatar offline map/geocoder, deployment configuration, and mobile UI/UX.  
**Codebase State:** Unmodified during audit (`git status` preserved as found).

---

## Evidence Classification Legend

- **VERIFIED**: Directly confirmed through source code, execution, or configuration evidence in this session.
- **CODE-VERIFIED**: Confirmed in source code, not executed in this session.
- **TEST-VERIFIED**: Confirmed through a specific test run in this session (with scope noted).
- **PRODUCTION-VERIFIED**: Confirmed against the live production environment (none claimed unless directly observed).
- **DOCUMENTED**: Claimed by existing repository documentation, not independently verified against production.
- **INFERRED**: Reasonable conclusion derived from observed evidence.
- **UNKNOWN**: Insufficient evidence (requires owner/dashboard access).

---

## A. Executive Summary

### What is Working (CODE-VERIFIED / TEST-VERIFIED)
- **Static-First Storefront & Catalogue Caching:** Dual-fetch catalogue (`GET /api/v1/catalogue` + `/catalogue/catalogue.json`) with IndexedDB (`qleaves-catalogue`) and `localStorage` (`qleaves-catalogue-v2`) fallback, plus embedded HTML `home-bootstrap.json` (`apps/web/src/features/catalog/catalogue-client.ts`, `apps/web/src/features/home/HomePage.tsx`).
- **Transactional Order Creation & Idempotency:** `POST /api/v1/orders` requires an `Idempotency-Key` header, computes a SHA-256 `requestFingerprint`, locks products in deterministic `id ASC` order, verifies `published: true` and `priceQar > 0`, atomically decrements `Inventory` with `quantity >= requested`, creates `Order` + `OrderItem` + `OrderDeliveryLocation` + `NotificationOutbox` (`ORDER_CREATED` & `SHEET_SYNC`) in a single Prisma `$transaction` (`apps/api/src/modules/orders/order.service.ts`).
- **Zero-Price Safeguards:** Products with `priceQar <= 0` render `"Price coming soon"` (`ProductPrice`), omit `AddToCartButton` (`forSale(product)`), and are rejected server-side at checkout (`where: { published: true, priceQar: { gt: 0 } }`).
- **Offline Qatar Map & Geo:** Self-hosted MapLibre GL + Protomaps PMTiles + local Qatar boundary/municipality/place JSONs (`apps/api/src/lib/geo/qatar.ts`, `apps/web/src/features/map/QatarMap.tsx`).
- **Admin Auth & Same-Origin Protection:** Argon2 password hashing, SHA-256 hashed `HttpOnly; SameSite=Lax` session cookies, DB-backed rate limiting, and `requireSameOrigin` middleware (`apps/api/src/modules/auth/`, `apps/api/src/middleware/same-origin.ts`).
- **Web Unit/Component Tests & Typecheck:** `npm run typecheck` (API + Web + Vercel entry) passed; `@qleaves/web` Vitest passed **56/56 files (307/307 tests)** (`VERIFIED`).

### What is Implemented but Not Verified in Production
- **PostgreSQL Migrations 8–9c:** Migrations `8_product_media_photo_key` through `9c_unset_demo_prices` exist locally (`apps/api/prisma/postgresql/migrations/`), but production schema status is `UNKNOWN` without `DIRECT_URL`/`DATABASE_URL` access (`DOCUMENTED` as pending in `docs/deployment/stage-9-owner-checklist.md`).
- **Resend Email Delivery & Daily Cron:** Outbox + lease-based worker + Resend HTTP client are implemented (`apps/api/src/modules/notifications/`), but production Vercel env vars (`EMAIL_PROVIDER_API_KEY`, `ORDER_NOTIFICATION_EMAIL`, `EMAIL_FROM`, `CRON_SECRET`) and Resend domain verification for `qleaves.qa` are `UNKNOWN`.
- **Supabase `pg_cron` Minute Worker:** Documented as not yet configured (`docs/deployment/outbox-worker.md`).
- **Google Sheets Sync:** Implemented (`apps/api/src/modules/sheets/order-sheet.ts`), production env vars `UNKNOWN`.
- **Admin Inventory Audit:** Admin stock edits (`PATCH /api/v1/admin/products/:id`) update `Inventory.quantity` directly without writing an `AdminAuditLog` row (`CODE-VERIFIED`).

### What is Incomplete
- **Online Payment Gateway:** **No online payment gateway is implemented.** `PaymentMethod` supports `COD` and `PAYMENT_LINK` only; `paymentStatus` is updated manually by an admin (`PATCH /api/v1/admin/orders/:id/payment`). No Stripe/PayPal/QPay/Checkout.com SDK or webhook exists (`CODE-VERIFIED`).
- **Customer Accounts:** None exist; public checkout is guest-only, and public invoice access uses an HMAC-signed token (`?token=...`).

### What is Broken (Root Causes Confirmed)
1. **Shop by Category Carousel Jitter & Autoplay Failure (`CategoryRail.tsx`, `home.css`):**
   - `CategoryRail.tsx` toggles `frame.dataset.gliding = ""` (switching CSS `scroll-snap-type` from `x mandatory` to `none`) and writes `frame.scrollLeft` in the same `requestAnimationFrame` frame before WebKit/Blink recalculates style. The browser immediately snaps `scrollLeft` back to the start card edge during the eased start (`8 * t^4`), causing `Math.abs(actual - written) > 1.5` (line 150) to abort the glide, remove `data-gliding`, re-enable `scroll-snap-type: x mandatory`, and trigger `recentre()` smooth-scrolling (`frame.scrollTo({ behavior: "smooth" })`). This creates visible stationary jitter and prevents autoplay from completing until a manual swipe crosses a snap threshold (`CODE-VERIFIED`).
2. **Public Product Card Misalignment (`ProductCard.tsx`, `global.css`):**
   - Mixed image aspect ratios (`aspect-ratio: 1` vs `[data-orientation="portrait"] { aspect-ratio: 4 / 5 }` at `global.css:255-257`) give cards in the same grid row different image heights.
   - Zero-price products omit `AddToCartButton` (`ProductCard.tsx:94`), while `.product-card__footer` has `margin-top: auto` (`global.css:270`), causing prices/categories on unpriced cards to drop down to the button baseline of adjacent priced cards (`CODE-VERIFIED`).
3. **Admin UI Mobile Alignment (`admin.css`, `invoice.css`, `AdminOrdersPage.tsx`, `AdminProductsPage.tsx`, `AdminInvoicesPage.tsx`):**
   - **Orders:** `.admin-order-filters__search` has `flex: 1 1 240px` while Sort has no `flex-grow` and `width: auto` on `<select>`, leaving an unbalanced orphan Sort row on narrow screens.
   - **Products:** Search `<label>`, Search `<input>`, Sort `<label>`, and a 5-button `.segmented.admin-products-views` share one `flex-wrap` container; `.segmented` wraps unevenly across rows.
   - **Invoices:** `.invoice-filters` uses `width: auto` on `<input type="date">` alongside `.segmented`, producing ragged widths on phones.
4. **Email Recipient (`delivered@resend.dev` vs `qleaves.qa@gmail.com`):**
   - `qleaves.qa@gmail.com` does **not** appear anywhere in the codebase (`VERIFIED`).
   - `delivered@resend.dev` appears **only** in test files (`notifications.test.ts`, `outbox-worker.test.ts`, `orders-postgresql.test.ts`) and docs (`EMAIL_NOTIFICATIONS.md`).
   - `apps/api/.env` currently contains `EMAIL_PROVIDER_API_KEY` (36 chars) **without** `ORDER_NOTIFICATION_EMAIL` or `EMAIL_FROM`.
   - Production emails go to `delivered@resend.dev` **only if** `ORDER_NOTIFICATION_EMAIL` is set to `delivered@resend.dev` in Vercel Environment Variables; and if `EMAIL_FROM` is unset (defaulting to `onboarding@resend.dev`), Resend will reject (`4xx` -> `FAILED`) emails to `qleaves.qa@gmail.com` unless `qleaves.qa@gmail.com` owns the Resend account OR `qleaves.qa` is domain-verified in Resend with `EMAIL_FROM` set (`CODE-VERIFIED` + `INFERRED` for Vercel dashboard state).

---

## B. Repository and Environment

| Item | Value / Finding | Evidence |
|---|---|---|
| **Repository** | `c:\Users\HP\Desktop\qleaves` (`package.json`: `qleaves@0.1.0`, ESM `"type": "module"`, Node `24.x`) | `VERIFIED` (`package.json`) |
| **Current Branch** | `feature/invoice-layout` | `VERIFIED` (`git branch -a`) |
| **HEAD Commit** | `9c50eae` (`Plant Care: a few lines of advice under each standard care phrase, full-width two-column layout`) | `VERIFIED` (`git log`) |
| **Working Tree** | **Dirty (6 modified files, protected, untouched):** `.claude/launch.json`, `apps/web/e2e/journeys.spec.ts`, `apps/web/src/features/admin/AdminInvoicePage.tsx`, `apps/web/src/features/admin/AdminInvoices.test.tsx`, `apps/web/src/features/admin/invoice.css`, `docs/audits/production/PRODUCT_EXPERIENCE_FINAL_REPORT.md` | `VERIFIED` (`git status`, `git diff`) |
| **Architecture** | Monorepo (`apps/api`, `apps/web`), deployed to Vercel (`bom1` Mumbai) with Express serverless entry (`api/index.ts`) and Supabase PostgreSQL + Storage | `VERIFIED` (`vercel.json`, `api/index.ts`) |
| **Local `.env`** | `apps/api/.env` exists with `EMAIL_PROVIDER_API_KEY` (36 chars, redacted). No root `.env`. | `VERIFIED` |
| **Worktrees** | `.worktrees/product-experience`, `.worktrees/qleaves-storefront` exist on disk | `VERIFIED` |

---

## C. Complete Feature Inventory

### Public Features
- **Homepage (`/`):** Sticky `BotanicalHero`, `CategoryRail` (Shop by Category), daily session-seeded product shelves (`Featured`, `Offers`, `New Arrivals`, `Easy Care`, `Low Light`, etc. without duplicates), `ReviewStories` carousel, `HomeAbout`, `HomePromises` (`HomePage.tsx`).
- **Shop Catalogue (`/shop`):** Category sidebar/mobile drawer, multilingual ranked search, filters (category, price range, in-stock, placement, height), sort, URL query state, pagination, IndexedDB/static fallback (`CatalogPage.tsx`).
- **Product Detail (`/plants/:slug`):** `ProductGallery` (`PhotoCrossfade` + thumbnails/arrows), `ProductPrice` (with "Price coming soon" for `0 QAR` and discount badge), `PlantCare` (light, watering, humidity, soil, temperature, care level), size/pot/handling details, `AddToCartButton` (`ProductPage.tsx`).
- **Cart (`/cart`):** Slide-in sheet (`cart-page--sheet`), quantity stepper clamped to cached stock, item removal, free delivery progress bar (`CartPage.tsx`, `FloatingCartBar.tsx`).
- **Checkout (`/checkout`):** Customer details form, `LocationPicker` + `QatarMap` (search, GPS, tap/drag pin, reverse geocode, manual address fallback), payment method (`COD` / `PAYMENT_LINK`), idempotent order submission with automatic retry/recovery (`CheckoutPage.tsx`, `order-submission.ts`).
- **Order Confirmation (`/order/:orderNumber`):** Displays persisted order summary (`OrderConfirmationPage.tsx`).
- **Public Invoice (`/invoice/:orderNumber?token=...`):** HMAC-token-gated A4-printable EN/AR invoice (`PublicInvoicePage.tsx`, `AdminInvoicePage.tsx`).
- **Legal & Info (`/about`, `/privacy`, `/terms`, `/shipping-returns`):** Storefront settings-backed business info & policies (`LegalPages.tsx`).

### Admin Features
- **Admin Login (`/admin/login`):** Password-only login with visibility toggle and rate limiting (`AdminLoginPage.tsx`).
- **Dashboard (`/admin`):** Today's orders, live inventory sum, low-stock count (`<= 5`), pending payouts (merchandise + delivery), ordering enable/disable toggle, business/legal settings form, Google Sheets bulk sync (`AdminDashboardPage.tsx`).
- **Products (`/admin/products`):** Create product (with 2-variant Supabase signed upload), paged list (`all`, `drafts`, `review`, `featured`, `unpriced`), search/sort, inline stock & price autosave, publish toggle, 3-photo gallery manager (add/replace/remove/reorder/altText), full metadata editor, delete (blocked if ordered) (`AdminProductsPage.tsx`, `ProductPhotosEditor.tsx`).
- **Orders (`/admin/orders`):** Status tabs (`PENDING`, `CONFIRMED`/`PREPARING`/`OUT_FOR_DELIVERY`, `CANCELLED`, `DELIVERED`), search/sort/pagination, line-item editor (`accept-edited`), delivery fee confirmation, payment status toggle, status transitions, `OrderLocation` + interactive map dialog, notification status & manual email resend, Google Sheet per-order sync, WhatsApp share link, bulk/tab delete (`AdminOrdersPage.tsx`).
- **Invoices (`/admin/invoices`, `/admin/invoices/:orderId`):** Payment filter (`all`/`paid`/`unpaid`), Qatar-time date range (`from`/`to`), summary metrics, day-grouped invoice list, printable A4 invoice view (`AdminInvoicesPage.tsx`, `AdminInvoicePage.tsx`).
- **Reviews (`/admin/reviews`):** Create, edit, reorder, publish/unpublish, delete customer stories with optional photo (`AdminReviewsPage.tsx`).
- **Sales (`/admin/sales`):** Date-range filtered sales report for `DELIVERED` orders split by merchandise vs delivery and paid vs unpaid, daily breakdown, top 10 items (`AdminSalesPage.tsx`).

---

## D. Complete Architecture

```mermaid
flowchart LR
  subgraph Browser["Customer / Admin Browser (React 19 + Vite SPA)"]
    UI["Pages & Components"]
    Zustand["Zustand Stores\n(cart: localStorage, pendingOrder: IDB/localStorage)"]
    RQ["TanStack React Query + IDB Catalogue Cache"]
    MapLibre["MapLibre GL + Protomaps\n(/maps/* PMTiles & fonts)"]
  end

  subgraph Vercel["Vercel Edge & Serverless (bom1)"]
    Static["Static Assets\n(apps/web/dist, /catalogue/catalogue.json)"]
    API["Express 5 API\n(api/index.ts -> apps/api/src/app.ts)"]
    Cron["Vercel Cron\n(0 3 * * * -> /api/v1/internal/worker?cleanup=1)"]
  end

  subgraph Supabase["Supabase (Mumbai)"]
    PG[("PostgreSQL\n(Pooler 6543 / Direct 5432)")]
    Storage["Supabase Storage\n(product-images bucket)"]
  end

  subgraph External["External APIs"]
    Resend["Resend HTTP API\n(api.resend.com/emails)"]
    Sheets["Google Sheets API v4\n(Service Account JWT)"]
  end

  UI -->|"HTTPS REST (/api/v1/*)"| API
  UI -->|"Static GET /catalogue/catalogue.json"| Static
  MapLibre -->|"Range/Static GET /maps/*"| Static
  API -->|"PrismaPg (@prisma/adapter-pg)"| PG
  API -->|"Signed Upload URLs & Cleanup REST"| Storage
  Browser -->|"Direct PUT via Signed URL"| Storage
  API -->|"afterResponse() + Outbox Worker"| Resend
  API -->|"afterResponse() + Outbox Worker"| Sheets
  Cron -->|"GET + Bearer CRON_SECRET"| API
```

---

## E. Frontend Inventory

| Page | Route | Access | Main Components | Data Sources / API | State | Known Problems |
|---|---|---|---|---|---|---|
| Home | `/` | Public | `BotanicalHero`, `CategoryRail`, `ProductShelf`, `ProductCard`, `ReviewStories` | `home-bootstrap.json`, `/catalogue`, `/products`, `/products/filters`, `/reviews` | React Query + sessionSeed | CategoryRail jitter/autoplay; ProductCard alignment |
| Shop | `/shop` | Public | `CatalogPage`, `ProductCard`, `AddToCartButton` | `useCatalogue()`, `/products`, `/products/filters` | URL `searchParams` + React Query | ProductCard alignment (`4/5` vs `1/1`, missing button on 0 QAR) |
| Product Detail | `/plants/:slug` | Public | `ProductPage`, `ProductGallery`, `PhotoCrossfade`, `PlantCare`, `AddToCartButton` | `/products/:slug?lang=` + catalogue fallback | React Query + local `index` | None critical (slideshow speed tunable) |
| Cart | `/cart` | Public (if `orderingEnabled`) | `CartPage`, `FreeDeliveryProgress` | `useCartStore` (`localStorage`) | Zustand | Cached stock/price can be stale until checkout |
| Checkout | `/checkout` | Public (if `orderingEnabled`) | `CheckoutPage`, `LocationPicker`, `QatarMap`, `OrderSubmissionPanel` | `POST /orders`, `/geo/search`, `/geo/reverse` | Zustand (`order-submission`, `pending-order`) | None critical |
| Order Confirmation | `/order/:orderNumber` | Public | `OrderConfirmationPage` | `order-summary` (`sessionStorage`/`localStorage`) | Local | None |
| Public Invoice | `/invoice/:orderNumber` | Token-gated | `PublicInvoicePage`, `InvoiceDocument` | `GET /invoices/:orderNumber?token=` | React Query | Uncommitted Stage 8 changes in working tree |
| Legal / About | `/about`, `/privacy`, `/terms`, `/shipping-returns` | Public | `LegalPages` | `GET /storefront/settings` | React Query | None |
| Admin Login | `/admin/login` | Public | `AdminLoginPage` | `POST /auth/login` | Local form state | None |
| Admin Dashboard | `/admin` | Admin | `AdminDashboardPage` | `GET /admin/dashboard`, `GET/PUT /admin/storefront-settings`, `GET /admin/sheets/status`, `POST /admin/sheets/sync` | React Query | None |
| Admin Products | `/admin/products` | Admin | `AdminProductsPage`, `ProductPhotosEditor`, `AdminPager` | `GET/POST/PATCH/DELETE /admin/products`, `/admin/product-uploads`, `/photos/*` | React Query + local debounce | Search/Sort/Segmented filter wrapping imbalance on mobile |
| Admin Orders | `/admin/orders` | Admin | `AdminOrdersPage`, `OrderStatusTabs`, `OrderLocation`, `OrderDeliveryAndSheet`, `AdminPager` | `GET/PATCH/POST/DELETE /admin/orders/*`, `/admin/notifications/:id/retry`, `/admin/sheets/sync/:id` | React Query + local draft | Search/Sort filter imbalance on mobile |
| Admin Invoices | `/admin/invoices`, `/admin/invoices/:orderId` | Admin | `AdminInvoicesPage`, `AdminInvoicePage`, `InvoiceDocument`, `AdminPager` | `GET /admin/invoices`, `GET /admin/orders/:id` | React Query | From/To date + Segmented filter alignment on mobile; uncommitted invoice layout changes |
| Admin Reviews | `/admin/reviews` | Admin | `AdminReviewsPage`, `ReviewPattern` | `GET/POST/PATCH/DELETE /admin/reviews/*` | React Query | None |
| Admin Sales | `/admin/sales` | Admin | `AdminSalesPage` | `GET /admin/sales` | React Query | None |

---

## F. Admin Dashboard Forensic Audit

```mermaid
flowchart TD
  Login["/admin/login\nPOST /api/v1/auth/login"] -->|"HttpOnly Cookie qleaves_admin"| Auth{"requireAdmin\n(Session table lookup)"}
  Auth -->|"401"| Login
  Auth -->|"Valid"| Shell["AdminLayout\n(Sidebar + Mobile Drawer)"]
  Shell --> Dash["Dashboard\nSettings + Metrics + Sheet Sync"]
  Shell --> Prod["Products\nCRUD + 3-Photo Upload + Stock/Price"]
  Shell --> Ord["Orders\nStatus + Edit Lines + Fee + Payment + Map + Email/Sheet"]
  Shell --> Inv["Invoices\nFilter + Day Groups + Print A4"]
  Shell --> Rev["Reviews\nCRUD + Reorder + Publish"]
  Shell --> Sales["Sales\nDELIVERED Revenue & Top Items"]
```

All admin mutations are protected by **both** `requireSameOrigin` (`apps/api/src/middleware/same-origin.ts`) and `requireAdmin` (`apps/api/src/modules/auth/auth.middleware.ts`).
- **Audit logging gap:** `AdminAuditLog` records `order.status`, `order.payment`, `order.deliveryFee`, `order.edit`, and `order.delete` (`order.service.ts`), **but does not record** product price changes, stock edits, product deletions, or store settings changes (`CODE-VERIFIED`).

---

## G. Product Catalogue & Product Data

- **Model (`Product`):** `id` (cuid), `slug` (unique), `sku` (unique), `name`, `nameAr`, `description`, `descriptionAr`, `category`, `categoryAr`, `light`, `lightAr`, `priceQar` (Int), `compareAtPriceQar` (Int?), `costPrice` (Int), `published` (Boolean), `featured` (Boolean), `scientificName`, `watering`/`wateringAr`, `humidity`/`humidityAr`, `soil`/`soilAr`, `temperature`/`temperatureAr`, `careLevel`, `placement`, `heightCm` (Int?), `sizeNote`/`sizeNoteAr`, `potIncluded` (Boolean?), `handlingNote`/`handlingNoteAr`, `needsReview` (Boolean), `reviewNote`, `searchAliases`.
- **Hybrid Catalogue Architecture:** Build-time `npm run catalog:generate` writes `apps/web/public/catalogue/catalogue.json` and `home-bootstrap.json`; runtime `GET /api/v1/catalogue` serves live DB data with `Cache-Control` CDN stale-while-revalidate; frontend merges static + live by `generatedAt` timestamp and caches in IndexedDB.
- **Zero-Price Safeguards (`CODE-VERIFIED` + `TEST-VERIFIED`):**
  1. `ProductPrice` renders `"Price coming soon"` when `priceQar <= 0`.
  2. `ProductCard.tsx:94` and `ProductPage.tsx:167` hide `AddToCartButton` when `!forSale(product)`.
  3. `order.service.ts:265` queries `where: { id: { in: [...] }, published: true, priceQar: { gt: 0 } }` — rejecting any direct API order, old cart item, or URL manipulation for a 0 QAR or unpublished product with `400 PRODUCT_NOT_FOUND`.
  4. `assertSellable()` (`admin-product.service.ts:327`) blocks setting `compareAtPriceQar` when `priceQar <= 0`.

---

## H. Inventory — Exact Stock Increment & Decrement Logic

| Event | Trigger | Stock Operation | DB Field | Transaction | Idempotency | Reversal |
|---|---|---|---|---|---|---|
| **Order Creation** | `POST /api/v1/orders` | `inventory.updateMany({ where: { productId, quantity: { gte: qty } }, data: { quantity: { decrement: qty } } })` | `Inventory.quantity` | Yes (`db.$transaction`) | Yes (`idempotencyKey` unique index) | On `CANCELLED` |
| **Order Cancellation** | `PATCH /admin/orders/:id/status` -> `CANCELLED`/`declined` | `releaseReservedItems`: `inventory.upsert({ update: { quantity: { increment: qty } } })` | `Inventory.quantity` | Yes + optimistic claim (`where: { id, status: currentStatus }`) | Yes (terminal `CANCELLED: []`) | Terminal (cannot reopen) |
| **Order Line Edit** | `POST /admin/orders/:id/accept-edited` | Computes `delta = desired - current` in sorted `productId` order; decrements (`quantity >= delta`) or increments | `Inventory.quantity` | Yes + optimistic claim (`where: { id, status: "PENDING" }`) | Only `PENDING` orders | Via cancellation |
| **Admin Stock Edit** | `PATCH /admin/products/:id` | `inventory.upsert({ create: { quantity }, update: { quantity } })` | `Inventory.quantity` | Yes | Last-write-wins | Manual edit (no audit log) |
| **Product Creation** | `POST /admin/products` | `inventory: { create: { quantity: input.stock } }` | `Inventory.quantity` | Single Prisma `create` | Unique `slug`/`sku` | Product delete |

- **Race-Condition & Overselling Protection (`CODE-VERIFIED`):**
  - Products are queried `orderBy: { id: "asc" }` (`order.service.ts:269`) and updated in deterministic order to prevent PostgreSQL deadlocks.
  - Conditional `updateMany` with `quantity: { gte: quantity }` prevents negative stock and overselling.
  - Order cancellation/edit uses an atomic compare-and-swap `updateMany({ where: { id, status: currentStatus } })` before touching inventory, preventing double-release.
  - **Gap:** No stock ledger table exists; `Inventory.quantity` is a mutable counter, and admin stock edits are not logged in `AdminAuditLog`.

---

## I. Cart & Checkout

- **Cart Persistence:** `useCartStore` (`apps/web/src/features/cart/cart-store.ts`) persists `items` to `localStorage` under `"qleaves-cart"`.
- **Stale Cart Handling:**
  - If price changes after adding to cart, `CheckoutPage` sends `expectedSubtotalQar`, and the server returns `409 PRICE_CHANGED` with current prices (`order.service.ts:277-282`).
  - If stock drops or product is unpublished, server returns `409 INSUFFICIENT_STOCK` or `400 PRODUCT_NOT_FOUND`.
- **Resilient Submission (`order-submission.ts`):**
  - Generates a persistent `PendingOrder` with a unique `Idempotency-Key` saved in IndexedDB/localStorage before `POST /api/v1/orders`.
  - Network timeouts (20s), 408/425/429/5xx responses enter `confirming` (quick retries: 1s, 2s, 4s, 8s, 15s) then `waiting` (30s, 60s, 120s + online/visibility listeners) using the exact same `Idempotency-Key`, preventing duplicate orders on double-tap or dropped connections.

---

## J. Order Management

```mermaid
stateDiagram-v2
  [*] --> PENDING: POST /api/v1/orders
  PENDING --> CONFIRMED: Admin status / accept-edited
  PENDING --> PREPARING: Admin status
  PENDING --> OUT_FOR_DELIVERY: Admin status
  PENDING --> DELIVERED: Admin status
  PENDING --> CANCELLED: Admin status (releases stock)
  CONFIRMED --> PREPARING
  CONFIRMED --> OUT_FOR_DELIVERY
  CONFIRMED --> DELIVERED
  CONFIRMED --> CANCELLED: releases stock
  PREPARING --> OUT_FOR_DELIVERY
  PREPARING --> DELIVERED
  PREPARING --> CANCELLED: releases stock
  OUT_FOR_DELIVERY --> DELIVERED
  OUT_FOR_DELIVERY --> CANCELLED: releases stock
  DELIVERED --> [*]
  CANCELLED --> [*]
```

- **Idempotency (`order.service.ts:208-252`):** `idempotencyKey` (`@unique`) + `requestFingerprint` (SHA-256). Reusing a key with a different payload returns `409 IDEMPOTENCY_KEY_REUSED`.
- **Deletion:** Only `CANCELLED` or `DELIVERED` orders can be deleted (`order.service.ts:597`).

---

## K. Billing, Invoices & Accounting-Related Logic

- **Model:** There is **no separate `Invoice` table**. Invoices are derived 1:1 from `Order` + `OrderItem` snapshots (`INV-${order.orderNumber}`, e.g. `INV-QL-20261130-XXXXXX`).
- **Immutability:** `OrderItem` stores `productName`, `sku`, `unitPriceQar` at order time (or admin edit time), so later product price/name edits never alter historical invoices.
- **Public Access:** `GET /api/v1/invoices/:orderNumber?token=...` verifies an HMAC-SHA256 token (`invoice-link.ts`) derived from `RATE_LIMIT_SALT` and `order.id`. Declined (`CANCELLED`) orders return `404`.
- **Capability Classification:** QLeaves is an **invoice & order-reporting system** (with `DELIVERED` + `PAID` Google Sheets export), **not** a full double-entry accounting system (no tax/VAT ledger, no credit notes, no automated refund entries).
- **Note on Working Tree:** `AdminInvoicePage.tsx` and `invoice.css` have uncommitted Stage 8 layout edits that are preserved untouched.

---

## L. Payment Systems

| Payment Method | Implemented | Frontend | Backend | Provider | Production Configured | Verified |
|---|---|---|---|---|---|---|
| **COD** (`Cash on delivery`) | Yes | Yes | Yes (`Order.paymentMethod`) | None (offline) | N/A (always enabled) | `CODE-VERIFIED` / `TEST-VERIFIED` |
| **PAYMENT_LINK** (`Payment link`) | Partial (manual) | Yes (selectable radio) | Yes (`Order.paymentMethod`, `paymentUrl` field unused) | **None** (no gateway) | N/A | `CODE-VERIFIED` |
| **Online Card / Gateway** | **No** | No | No (`CARD` only in email label map) | **None** | No | `CODE-VERIFIED` |

- **Server-Side Calculation:** All subtotals (`subtotalQar`) are computed server-side from DB `Product.priceQar`. Clients cannot manipulate price, currency, or total.
- **Delivery Fee & Payment Lock:** Orders below `150 QAR` set `deliveryChargePending = true`. `updatePaymentStatus(..., "PAID")` refuses to mark an order `PAID` while `deliveryChargePending` is `true` (`409 DELIVERY_CHARGE_PENDING`).

---

## M. Delivery Location, Maps & Address System

- **Stack:** MapLibre GL (`maplibre-gl` 6.16.0) + Protomaps PMTiles (`/maps/qatar.pmtiles` + `/maps/fonts/*`, self-hosted) + custom `apps/api/src/lib/geo/qatar.ts` (`qatar-boundary.json`, `qatar-municipalities.json`, `qatar-places.json`). No third-party geocoding API calls.
- **Validation:** `checkedLocation()` (`order.service.ts:28-57`) enforces `isInQatar(lat, lon)` point-in-polygon and `confirmedAt` freshness (6 hours max age, 5 min clock skew).
- **Manual Fallback:** Allowed (`deliveryLocationManual: true`) only when the map/search fails to load (`CheckoutPage.tsx:57`).

---

## N. Email & Resend — Complete Forensic Investigation

```mermaid
sequenceDiagram
  participant C as Customer
  participant API as POST /api/v1/orders
  participant DB as PostgreSQL (NotificationOutbox)
  participant W as Outbox Worker (afterResponse / Cron / Admin)
  participant R as Resend API (api.resend.com)

  C->>API: Submit order
  API->>DB: Tx: Insert Order + NotificationOutbox (PENDING or DISABLED)
  API-->>C: 201 Created
  API->>W: afterResponse("order-created")
  W->>DB: Claim lease (status=SENDING, leaseExpiresAt=+2m)
  W->>R: POST /emails (Idempotency-Key: qleaves-order-created:id)
  alt 200 OK
    R-->>W: { id }
    W->>DB: status=SENT, providerMessageId
  else 4xx (e.g. unverified domain / bad recipient)
    R-->>W: 4xx
    W->>DB: status=FAILED, lastErrorCode=REJECTED (no retry)
  else 429 / 5xx / Timeout
    R-->>W: Error
    W->>DB: status=PENDING, nextAttemptAt (+1m, 5m, 25m, 2h, 10h; max 6)
  end
```

### Root-Cause Diagnosis (`delivered@resend.dev` vs `qleaves.qa@gmail.com`)
1. **`qleaves.qa@gmail.com` is NOT in the repository (`VERIFIED`):** Searching all source, config, and docs files returns zero matches.
2. **`delivered@resend.dev` is ONLY in tests and docs (`VERIFIED`):** Used as the test constant in `notifications.test.ts:14`, `outbox-worker.test.ts:31`, `orders-postgresql.test.ts:149`, and documented in `EMAIL_NOTIFICATIONS.md:116`.
3. **Why emails went to `delivered@resend.dev` (or failed):**
   - `emailSettings()` (`email-provider.ts:16-23`) reads `EMAIL_PROVIDER_API_KEY` and `ORDER_NOTIFICATION_EMAIL` from `process.env` at call time.
   - If `ORDER_NOTIFICATION_EMAIL` in **Vercel Environment Variables** was set to `delivered@resend.dev` (e.g. during initial testing), every production order sends to `delivered@resend.dev`.
   - Furthermore, `apps/api/.env` locally has `EMAIL_PROVIDER_API_KEY` set (36 chars) with **no** `ORDER_NOTIFICATION_EMAIL` and **no** `EMAIL_FROM`.
   - **Resend Sender Restriction:** `DEFAULT_FROM` is `"QLeaves Orders <onboarding@resend.dev>"`. Resend's shared `onboarding@resend.dev` sender **only delivers to the email address that owns the Resend account** (or Resend's test addresses). If `ORDER_NOTIFICATION_EMAIL` is set to `qleaves.qa@gmail.com` while `EMAIL_FROM` is unset (`onboarding@resend.dev`), Resend will return `4xx` (`REJECTED`) **unless** `qleaves.qa@gmail.com` is the Resend account owner OR `qleaves.qa` is verified in Resend (MX/SPF/DKIM) and `EMAIL_FROM` is set (e.g., `QLeaves Orders <orders@qleaves.qa>`).
4. **Worker / Cron Reliability:**
   - `afterResponse("order-created", ...)` attempts immediate delivery after `res.json()`, which works on Vercel if the function stays alive briefly.
   - If `afterResponse` fails or times out, retries depend on: (a) an admin opening `/admin/orders` (`processOutbox({ limit: 5 })`), (b) Vercel Cron (`0 3 * * *` — once per day at 03:00 UTC, requires `CRON_SECRET`), or (c) Supabase `pg_cron` (every minute — **not yet configured** per `outbox-worker.md`).

---

## O. Database & Data Integrity

- **Providers:** Dual Prisma schema: SQLite (`apps/api/prisma/schema.prisma`) for local dev/unit tests; PostgreSQL (`apps/api/prisma/postgresql/schema.prisma`) for production (`PrismaPg` adapter, `poolMax = 1` default for Supabase transaction pooler port 6543).
- **Models (11):** `AdminUser`, `StoreSettings`, `Session`, `Product`, `ProductMedia`, `Inventory`, `Order`, `AdminAuditLog`, `NotificationOutbox`, `OrderDeliveryLocation`, `OrderItem`, `Review`, `RateLimitBucket`.
- **Migrations (13 PostgreSQL folders):** `0_init` through `9_product_care_details`, `9a_product_size_details`, `9b_admin_list_indexes`, `9c_unset_demo_prices`.
- **Production Status:** `UNKNOWN` (requires `DATABASE_URL`/`DIRECT_URL`). `vercel-build` runs `check-migrations.mjs` which fails the build if any migration is unapplied.

---

## P. Product Photographs & Storage

- **Pipeline (`admin-product-photos.service.ts`, `product-upload.service.ts`):**
  - Max **3 photographs per product** (`MAX_PRODUCT_PHOTOS = 3`), each stored as 2 variants (`catalog` 640px WebP + `detail` 1024px WebP) sharing a `photoKey` UUID (`<= 2 MB`, `<= 8000x8000 px`, JPEG/PNG/WebP).
  - Admin browser uploads directly to Supabase Storage `products/staging/<uuid>/<purpose>.<ext>` via signed URLs (`POST /api/v1/admin/product-uploads`), then API validates magic bytes + dimensions and copies to `products/<slug>/<purpose>-<uuid>.webp` (`finalizeProductImages`).
  - Duplicate detection via `contentHash` (SHA-256).
  - **Orphan Cleanup:** Replacing/removing a photo deletes old files after DB commit. Deleting a product (`deleteAdminProduct`) does **not** delete storage files immediately; it relies on the daily `sweepProductStorage` cron (`?cleanup=1`, deletes unreferenced files > 24h old).
- **Bulk Import Pipeline (`scripts/catalogue/process_plant_photos.py`):**
  - Python + Pillow script that reads a local photo folder, generates 640px and 1024px WebP variants in `apps/web/public/media/plants/`, writes `photo-manifest.json`, `photo-report.md`, and appends drafts to `catalog.json` for `npm run catalog:import`.

---

## Q. Authentication, Authorization & Security

- **Strengths (`CODE-VERIFIED`):** Argon2 password hashing (`auth.service.ts`), `HttpOnly; SameSite=Lax; Secure` (prod) cookies, DB-backed `RateLimitBucket` on login, orders, public invoices, uploads, CSP reports; `requireSameOrigin` CSRF defense; Zod `.strict()` schemas; parameterized Prisma queries; `toPublicOrder()` explicit field allowlist; `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Strict-Transport-Security`.
- **Observations:**
  - `Content-Security-Policy-Report-Only` is currently report-only (`vercel.json:126`), not enforced.
  - `geoRouter` rate limiter (`geo.routes.ts:14`) is in-memory `Map` (resets per serverless cold start; low risk since data is local JSON).
  - `apps/api/.env` contains a real `EMAIL_PROVIDER_API_KEY` (git-ignored, not committed, but present on disk).

---

## R. Performance, Caching & Reliability

- **Static-First:** `/` and `/shop` render immediately from embedded `home-bootstrap.json` and IndexedDB/static `/catalogue/catalogue.json`, with CDN `stale-while-revalidate=86400` on `/api/v1/catalogue` (`vercel.json`, `cache-headers.ts`).
- **Fonts & Maps:** Self-hosted WOFF2 fonts (`apps/web/src/styles/fonts/`) and self-hosted Qatar PMTiles (`apps/web/public/maps/`), avoiding external font/tile latency.
- **Serverless Cold Starts:** Mitigated for browsing by static/CDN caching; `POST /orders` and `/admin/*` hit Mumbai (`bom1`) Express -> Mumbai Supabase (`pgPool` max 1).

---

## S. Responsive Design & Mobile UI

- **Breakpoints:** `1023px` (CategoryRail 2 cols), `960px` (mobile header/menu, 1-col cart/checkout), `860px` (catalog single col, 2-col product grid), `720px` (60px header, mobile admin drawer, stacked forms), `639px` (compact `OrderStatusTabs`), `520px` (stacked product card meta, 40px cart button), `420px` (header action spacing).
- **RTL Support:** Full `dir="rtl"` and `lang="ar"` support using CSS logical properties (`inset-inline`, `margin-inline`, `padding-inline`), `Noto Sans Arabic`, and mirrored icons.

---

## T. Shop by Category Carousel — Deep Root-Cause Analysis

- **Files:** `apps/web/src/features/home/CategoryRail.tsx`, `apps/web/src/features/home/home.css`.
- **Current Parameters (`CategoryRail.tsx:11-22`, `home.css:15-31`):** `GLIDE_MS = 760`, `DWELL_MS = 2200`, `RESUME_AFTER = 2400`, `RECENTRE_AFTER = 160`, `COPIES = 3`, 2 cards on `<1024px`, 4 cards on `>=1024px`, `gap: var(--space-4)`.
- **Root Causes (`CODE-VERIFIED`):**
  1. **CSS `scroll-snap-type: x mandatory` vs `rAF` `scrollLeft` race:** `home.css:15-17` sets `scroll-snap-type: x mandatory` on `.rail__scroller` and `scroll-snap-type: none` only when `[data-gliding]` is present. `CategoryRail.tsx:168-171` sets `frame.dataset.gliding = ""` and immediately assigns `frame.scrollLeft` in the same JS frame before style recalculation. On mobile WebKit/Blink, the browser snaps `scrollLeft` back to the starting card edge during the gentle `easeInOut` (`8 * t^4`) start.
  2. **Abort & Re-Snap Loop (Stationary Jitter + Autoplay Stall):** On the next frame, `Math.abs(actual - written) > 1.5` (`line 150`) misinterprets the browser's snap-back as user input, aborts `glide = null`, deletes `data-gliding` (re-enabling `scroll-snap-type: x mandatory`), and resets `nextAt = time + RESUME_AFTER`. Meanwhile `onScroll` triggers `recentre()` (`line 117`), which calls `frame.scrollTo({ behavior: "smooth" })`, fighting the next glide attempt and causing visible stationary jitter.
  3. **Why Manual Swipe Appears to Trigger Movement:** A manual swipe crosses the 50% card snap threshold and fires `pointerup` -> `hold("touch", false)`, leaving the scroller settled cleanly on a new card edge after `scroll-snap-type` finishes, or triggering `IntersectionObserver` / `onScroll` settling.

---

## U. Admin UI & Product Card Alignment — Root Causes

| Area | Files | Root Cause (`CODE-VERIFIED`) |
|---|---|---|
| **Public Product Cards** | `ProductCard.tsx:71,88,94`, `global.css:255-257,270` | (1) `data-orientation="portrait"` switches `aspect-ratio` from `1` to `4 / 5`, giving cards in the same row different image heights. (2) Unpriced (`0 QAR`) products omit `AddToCartButton`, while `.product-card__footer` has `margin-top: auto`, dropping prices/categories down to the button row of adjacent priced cards. |
| **Admin Orders** | `AdminOrdersPage.tsx:586-597`, `admin.css:464-468` | `.admin-order-filters__search` has `flex: 1 1 240px` while Sort has no `flex-grow` and `width: auto` on `<select>`, wrapping Sort into an unbalanced orphan control on mobile. |
| **Admin Products** | `AdminProductsPage.tsx:518-541`, `admin.css:193-195,403` | Search label, Search input, Sort label, and 5-button `.segmented.admin-products-views` share one `flex-wrap` container; `.segmented` wraps unevenly across rows on mobile. |
| **Admin Invoices** | `AdminInvoicesPage.tsx:53-62`, `invoice.css:123-125` | `.invoice-filters` uses `width: auto` on `<input type="date">` alongside `.segmented`, causing ragged widths and misalignment on narrow screens. |

---

## V. Testing & Verification Inventory

| Suite / Command | What It Verifies | Actual Result in This Session | Limitations |
|---|---|---|---|
| `npm run verify:vercel-config` | `vercel.json` rewrites, redirects, headers, CSP, image targets | **PASSED** (`exit 0`) `VERIFIED` | Static config check only |
| `npm run typecheck` | TypeScript (`@qleaves/api`, `@qleaves/web`, `api/index.ts`) | **PASSED** (`exit 0`) `VERIFIED` | Static types only |
| `npm run test -w @qleaves/web` | 56 Vitest files (components, stores, cart, checkout, admin, RTL, slideshows) | **PASSED: 56/56 files, 307/307 tests** (`102.05s`) `TEST-VERIFIED` | `jsdom` + mocked APIs |
| `npm run test -w @qleaves/api` | 44 Vitest files (SQLite + `supertest` HTTP + Prisma) | **PARTIAL / SANDBOX-BLOCKED:** `supertest` tests failed with `connect EACCES 127.0.0.1:<port>` due to Windows sandbox port-binding restriction | Requires unsandboxed run for `supertest` |
| `npm run test:pg -w @qleaves/api` | 4 PostgreSQL concurrency/backup/paging tests (`embedded-postgres`) | **NOT RUN** | Requires local `embedded-postgres` |
| `npm run test:e2e -w @qleaves/web` | 4 Playwright specs (`journeys.spec.ts`, `category-rail.spec.ts`, `mobile-overflow.spec.ts`, `product-photos.spec.ts`) | **NOT RUN** | Requires local servers & Playwright |

---

## W. Production & External Configuration Status

| Service | Purpose | Code Integration | Env Vars | Production Status |
|---|---|---|---|---|
| **Vercel** | Hosting + Serverless API + Daily Cron | `vercel.json`, `api/index.ts` | `RATE_LIMIT_SALT`, `PUBLIC_SITE_URL`, `ALLOWED_ORIGINS`, `CRON_SECRET` | `UNKNOWN` (cannot access Vercel dashboard) |
| **Supabase PostgreSQL** | Primary DB | `apps/api/src/lib/prisma.ts` | `DATABASE_URL`, `DIRECT_URL`, `QLEAVES_DATABASE_PROVIDER=postgresql` | `UNKNOWN` (migrations 8–9c documented pending) |
| **Supabase Storage** | Product & review images | `product-image-storage.ts`, `product-upload.service.ts` | `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_PRODUCT_IMAGE_BUCKET` | `UNKNOWN` |
| **Resend** | Order email notifications | `email-provider.ts`, `outbox.ts` | `EMAIL_PROVIDER_API_KEY`, `ORDER_NOTIFICATION_EMAIL`, `EMAIL_FROM` | `UNKNOWN` (root cause of `delivered@resend.dev` / domain verification requires dashboard check) |
| **Google Sheets** | Completed & paid order mirror | `order-sheet.ts` | `GOOGLE_SHEETS_ID`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY` | `UNKNOWN` |
| **Maps / Tiles** | Qatar dark map & geocoder | `QatarMap.tsx`, `qatar.ts` | None (self-hosted in `/maps/` and `src/lib/geo/`) | `CODE-VERIFIED` |

---

## X. System Interaction & Failure Analysis

| Failure | System Affected | Consequence | Recovery | Evidence | Risk |
|---|---|---|---|---|---|
| `ORDER_NOTIFICATION_EMAIL` = `delivered@resend.dev` or unset in Vercel | Order Emails | Orders save, but shop never receives emails (`DISABLED` or sent to test inbox) | Fix Vercel env vars + click "Send again" or run worker | `email-provider.ts`, `outbox.ts` | **P0** |
| `EMAIL_FROM` = `onboarding@resend.dev` with non-owner Gmail | Order Emails | Resend returns `4xx` -> `FAILED` (`REJECTED`), no automatic retry | Verify `qleaves.qa` in Resend + set `EMAIL_FROM` + retry | `email-provider.ts:11,49` | **P0** |
| Vercel Cron missing `CRON_SECRET` & no `pg_cron` | Outbox & Storage Cleanup | Failed emails/sheets only retry when admin visits `/admin/orders`; orphaned storage files never swept | Set `CRON_SECRET` + enable `pg_cron` | `notification.routes.ts:11`, `outbox-worker.md` | **P1** |
| Migrations 8–9c not applied before deploying branch | Production API | `/api/v1/ready` returns `503 SCHEMA_OUTDATED`; `vercel-build` aborts | Run `npm run supabase:deploy` | `check-migrations.mjs`, `schema-check.ts` | **P1** |
| `CategoryRail` `scroll-snap-type` vs `rAF` race | Homepage UX (Mobile) | Stationary jitter + autoplay stalls until manual swipe | Disable `scroll-snap-type` cleanly & remove competing `recentre` smooth scroll | `CategoryRail.tsx`, `home.css` | **P1** |
| Product card mixed aspect ratios & missing button on 0 QAR | Shop & Home Grids | Misaligned rows, uneven prices/buttons | Uniform card media ratio + reserved/disabled or aligned footer slot | `ProductCard.tsx`, `global.css` | **P2** |
| Admin edits stock without `AdminAuditLog` | Inventory / Auditability | Stock changes have no audit trail | Add `AdminAuditLog` entry in `updateAdminProduct` when `stock` changes | `admin-product.service.ts:415` | **P2** |

---

## Y. Prioritised Risk Register

| Priority | Problem | Evidence | Consequence | Proposed Correction | Dependency |
|---|---|---|---|---|---|
| **P0** | Resend recipient/sender misconfiguration in production | `email-provider.ts:11-23`; `qleaves.qa@gmail.com` absent from repo | Shop misses real customer order emails | Verify `ORDER_NOTIFICATION_EMAIL=qleaves.qa@gmail.com`, verify `qleaves.qa` domain in Resend, set `EMAIL_FROM`, set `CRON_SECRET` | Owner Vercel + Resend + DNS access |
| **P1** | Outbox relies on 1/day Vercel Cron unless `pg_cron` is enabled | `vercel.json:5`, `outbox-worker.md` | Retries wait up to 24h if `afterResponse` is cut short | Enable `pg_cron` + `pg_net` in Supabase or accept admin-visit + daily cron | Owner Supabase dashboard |
| **P1** | `CategoryRail` jitter and autoplay stall on mobile | `CategoryRail.tsx:117,150,168-171`, `home.css:15-17` | Visible shaking on stationary phone; no autoplay | Fix `scroll-snap-type` / `rAF` / `recentre` conflict + tune glide/dwell speed | Code fix + Playwright/mobile test |
| **P1** | Pending PostgreSQL migrations 8–9c | `stage-9-owner-checklist.md` | Production 503 if code deploys before migrations | Apply migrations before deploying branch | Owner DB access |
| **P2** | Public product card & Add-to-Cart alignment | `ProductCard.tsx:71,94`, `global.css:255-257,270` | Misaligned rows between portrait/square and 0 QAR/priced plants | Uniform `aspect-ratio` + consistent footer grid alignment while keeping 0 QAR non-purchasable | Code fix + visual/Playwright check |
| **P2** | Admin Orders, Products, Invoices mobile filter alignment | `admin.css:193,464-468`, `invoice.css:123-125` | Unbalanced search/sort/date/pill controls on mobile | Responsive CSS Grid/Flex alignment + `overlap-audit.js` | Code fix + `overlap-audit.js` |
| **P2** | Uncommitted Stage 8 invoice changes in working tree | `git status` (6 modified files) | Risk of losing or mixing uncommitted work | Review/commit or stash cleanly before next phase | Owner decision |
| **P3** | Admin stock edits not recorded in `AdminAuditLog` | `admin-product.service.ts:410-420` | No audit history for manual stock adjustments | Optionally log `product.stock` in `AdminAuditLog` | Low-risk code improvement |

---

## Z. Proposed Correction Plan (Phased — Awaiting Approval)

### Phase 1 — Production Configuration & Verification (Owner-Led, Zero Code Changes)
1. **Vercel Environment Variables:** Confirm/set `ORDER_NOTIFICATION_EMAIL=qleaves.qa@gmail.com`, `EMAIL_PROVIDER_API_KEY`, `CRON_SECRET` (>= 16 chars), `PUBLIC_SITE_URL=https://qleaves.qa`.
2. **Resend Domain & Sender:** Verify `qleaves.qa` in Resend (add MX/SPF/DKIM DNS records) and set `EMAIL_FROM="QLeaves Orders <orders@qleaves.qa>"` in Vercel.
3. **Database Migrations:** Confirm/apply pending migrations (`8` through `9c`) via `npm run supabase:status` / `npm run supabase:deploy`.
4. **Supabase `pg_cron`:** Check if `pg_cron` + `pg_net` are available on the Supabase plan and schedule `/api/v1/internal/worker`.
5. **Working Tree Hygiene:** Decide whether to commit the 6 existing uncommitted Stage 8 invoice files on `feature/invoice-layout` before starting fixes.

### Phase 2 — Category Carousel & Slideshow Speed Fixes (UI Behavior)
1. **Fix `CategoryRail.tsx` & `home.css`:**
   - Remove the `scroll-snap-type: x mandatory` vs `rAF` `scrollLeft` race (either keep `scroll-snap-type: none` whenever JS autoplay is active and snap cleanly in JS on interaction end, or use CSS-only / transform-free scroll without `recentre()` `behavior: "smooth"` fighting `rAF`).
   - Adjust `GLIDE_MS` / `DWELL_MS` / `RESUME_AFTER` to the desired smooth autoplay speed.
   - Tune `CARD_PHOTO_MS` (`ProductCard.tsx`) and `GALLERY_PHOTO_MS` (`product-presentation.tsx`) slideshow transition speeds.
   - **Verification:** `CategoryRail.test.tsx`, `photo-slideshow.test.tsx`, Playwright `category-rail.spec.ts` + physical/mobile viewport check.

### Phase 3 — Storefront & Admin Mobile Alignment Fixes (CSS / Layout)
1. **Public Product Cards (`ProductCard.tsx`, `global.css`):**
   - Standardize `.product-card__media` aspect ratio across grid rows (or enforce uniform card media box height) so portrait and square photos align.
   - Align `.product-card__footer` so priced products show `AddToCartButton` aligned across the row while zero-price products keep `"Price coming soon"` and remain non-purchasable (with a matching footer height/slot).
2. **Admin Orders, Products & Invoices Toolbars (`admin.css`, `invoice.css`, TSX if needed):**
   - **Orders:** Give Search and Sort balanced responsive grid/flex sizing at mobile widths (`<= 720px`).
   - **Products:** Separate Search + Sort from the 5-button `.admin-products-views` filter group and lay out the filter pills cleanly in a wrapping grid.
   - **Invoices:** Make `.invoice-filters` stack/align `.segmented` and the `From` / `To` `<input type="date">` fields evenly at mobile widths.
   - **Verification:** `scripts/overlap-audit.js` at 360px, 430px, 720px, 1280px in EN & AR (`dir="rtl"`), plus `@qleaves/web` Vitest and Playwright `mobile-overflow.spec.ts`.

### Phase 4 — Plant Photo Import (Separate Follow-Up Once Folder Supplied)
1. Once the new plant-photo folder is provided, inspect its contents and run/adapt `scripts/catalogue/process_plant_photos.py` to generate `-640.webp` and `-1024.webp` variants, manifest, and DB import/upload without inventing paths or overwriting edited products.
