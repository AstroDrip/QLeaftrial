import express, { type Express } from "express";
import { accessSync } from "node:fs";
import { resolve } from "node:path";

const headers = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(self)",
  "Content-Security-Policy-Report-Only": "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.supabase.co; connect-src 'self' https://*.supabase.co; font-src 'self' data:; report-uri /api/v1/security/csp-report",
};

const legacyPlantFiles = {
  "house-plant.jpg": "schefflera-640.webp",
  "fiddle-leaf-fig.jpg": "schefflera-640.webp",
  "snake-plant.jpg": "sansevieria-snake-plant-big-size-640.webp",
  "monstera-deliciosa.jpg": "monstera-deliciosa-big-size-120-cm-640.webp",
  "aloe-vera.jpg": "aloe-vera-640.webp",
  "peace-lily.jpg": "peace-lily-big-size-640.webp",
};

export function setStandaloneHeaders(app: Express) {
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.set(headers);
    if (process.env.QLEAVES_STAGING === "1") res.setHeader("X-Robots-Tag", "noindex, nofollow");
    if (req.secure) res.setHeader("Strict-Transport-Security", "max-age=31536000");
    next();
  });
}

export function mountLegacyBlogRedirects(app: Express) {
  app.get(["/blog", "/blog/:slug"], (request, response) => {
    const destination = request.originalUrl.replace(/^\/blog(?=\/|$)/, "/green-spaces");
    response.redirect(308, destination);
  });
}

export function mountStandaloneStorefront(app: Express, directory: string) {
  const root = resolve(directory);
  const index = resolve(root, "index.html");
  accessSync(index);
  app.use("/api", (_req, res) => res.status(404).json({ error: { code: "NOT_FOUND", message: "API route not found" } }));
  app.use(express.static(root, {
    index: false,
    redirect: false,
    setHeaders(res, file) {
      const path = file.slice(root.length).replaceAll("\\", "/");
      if (path.startsWith("/assets/")) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      if (path.startsWith("/catalogue/")) res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=86400");
      if (path.startsWith("/maps/") || path.startsWith("/media/")) res.setHeader("Cache-Control", "public, max-age=86400");
    },
  }));
  for (const [legacy, actual] of Object.entries(legacyPlantFiles)) {
    app.get(`/media/plants/${legacy}`, (_req, res) => res.sendFile(resolve(root, "media", "plants", actual)));
  }
  app.get("/{*path}", (req, res, next) => {
    if (/\.[a-z\d]+$/i.test(req.path) || !req.accepts("html")) return next();
    res.setHeader("Cache-Control", "no-cache");
    if (req.path.startsWith("/invoice/")) res.setHeader("Referrer-Policy", "no-referrer");
    return res.sendFile(index);
  });
}
/**
 * Render split-hosting fallback: the Static Site serves real files from its CDN,
 * while this API service returns the SPA shell only for browser page navigations.
 * File-like misses (for example hashed .js/.css assets) must stay real 404s.
 */
// Keep this route list aligned with the public and admin routes in apps/web/src/app/router.tsx.
// Product and blog routes are also handled by the server-rendered metadata router when enabled.
const standaloneSpaPaths = new Set([
  "/",
  "/ar",
  "/review",
  "/shop",
  "/cart",
  "/checkout",
  "/privacy",
  "/terms",
  "/shipping-returns",
  "/about",
  "/services",
  "/blog",
  "/green-spaces",
  "/admin/login",
  "/admin",
  "/admin/products",
  "/admin/orders",
  "/admin/sales",
  "/admin/invoices",
  "/admin/reviews",
  "/admin/blog",
]);

function isKnownStandaloneSpaPath(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (standaloneSpaPaths.has(path)) return true;
  if (/^\/admin(?:\/.*)?$/.test(path)) return true; // The React admin wildcard redirects to /admin.
  return /^\/(?:plants|blog|green-spaces|order|invoice)\/[^/]+$/.test(path);
}

export function mountStandaloneShellFallback(app: Express, directory: string) {
  const index = resolve(resolve(directory), "index.html");
  accessSync(index);
  app.get("/{*path}", (req, res, next) => {
    if (/\.[a-z\d]+$/i.test(req.path) || !req.accepts("html")) return next();
    res.setHeader("Cache-Control", "no-cache");
    if (req.path.startsWith("/invoice/")) res.setHeader("Referrer-Policy", "no-referrer");
    // Return the app shell for unknown browser URLs so React can render its NotFoundPage,
    // but preserve the real HTTP 404 status instead of creating a search-engine soft 404.
    return res.status(isKnownStandaloneSpaPath(req.path) ? 200 : 404).sendFile(index);
  });
}