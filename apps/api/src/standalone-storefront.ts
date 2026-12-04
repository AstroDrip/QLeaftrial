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
