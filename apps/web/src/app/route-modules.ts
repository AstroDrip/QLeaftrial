// Page chunks are code-split; these loaders are shared by the router and by
// prefetching so a page's code is usually downloaded before it is clicked.
export const loadCatalog = () => import("../features/catalog/CatalogPage");
export const loadProduct = () => import("../features/catalog/ProductPage");
export const loadCart = () => import("../features/cart/CartPage");
export const loadCheckout = () => import("../features/checkout/CheckoutPage");
export const loadConfirmation = () => import("../features/checkout/OrderConfirmationPage");
export const loadLegal = () => import("../features/legal/LegalPages");

const byPath: Array<[RegExp, () => Promise<unknown>]> = [
  [/^\/shop/, loadCatalog],
  [/^\/plants\//, loadProduct],
  [/^\/cart/, loadCart],
  [/^\/checkout/, loadCheckout],
  [/^\/(about|privacy|terms|shipping-returns)/, loadLegal],
];

const requested = new Set<() => Promise<unknown>>();

function load(loader: () => Promise<unknown>): void {
  if (requested.has(loader)) return;
  requested.add(loader);
  // A failed prefetch is retried by the router when the page is opened.
  loader().catch(() => requested.delete(loader));
}

function canPrefetch(): boolean {
  if (typeof window === "undefined" || document.hidden) return false;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !connection?.saveData && !/(^|-)2g$|^3g$/.test(connection?.effectiveType ?? "");
}

export function prefetchRoute(path: string): void {
  if (!canPrefetch()) return;
  const match = byPath.find(([pattern]) => pattern.test(path));
  if (match) load(match[1]);
}

// After the first page settles, quietly fetch the pages most visits go to next.
export function prefetchLikelyRoutes(): (() => void) | undefined {
  if (!canPrefetch()) return;
  const run = () => { if (canPrefetch()) [loadCatalog, loadProduct, loadCart].forEach(load); };
  if (typeof window.requestIdleCallback === "function" && typeof window.cancelIdleCallback === "function") {
    const id = window.requestIdleCallback(run);
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(run, 1500);
  return () => window.clearTimeout(id);
}
