// Local development only: read apps/api/.env if it exists (it is ignored by Git). Vercel sets its own variables
// and never runs this file.
if (!process.env.QLEAVES_DISPOSABLE_DATA_DIR) {
  try { process.loadEnvFile(".env"); } catch { /* no local .env: nothing to load */ }
}

import type { Express } from "express";

const { createApp } = await import("./app.js");
const { config } = await import("./config.js");
const { closePool, runtimePoolOptions } = await import("./lib/pg-pool.js");
// Fail fast on an unsafe runtime configuration without contacting the database.
runtimePoolOptions();
const { settleBackgroundWork } = await import("./lib/after-response.js");

const webDirectory = process.env.QLEAVES_WEB_DIST;
let beforeRoutes: ((application: Express) => void) | undefined;

if (webDirectory) {
  // The Render API service also builds the web shell. It uses that shell only to render
  // request-specific SEO metadata; the Static Site remains the sole owner of frontend assets.
  const { access, readFile } = await import("node:fs/promises");
  const { resolve } = await import("node:path");
  const { setStandaloneHeaders, mountLegacyBlogRedirects } = await import("./standalone-storefront.js");
  const { createPageMetadataRouter } = await import("./modules/seo/page-metadata.js");
  const shellPath = resolve(process.cwd(), webDirectory, "index.html");
  await access(shellPath);

  let builtShell: Promise<string> | undefined;
  const loadShell = () => {
    if (!builtShell) {
      builtShell = readFile(shellPath, "utf8").catch(error => {
        builtShell = undefined;
        throw error;
      });
    }
    return builtShell;
  };

  beforeRoutes = application => {
    setStandaloneHeaders(application);
    mountLegacyBlogRedirects(application);
    application.use(createPageMetadataRouter(loadShell));
  };
}

const app = createApp({ beforeRoutes });

if (webDirectory) {
  // The public Static Site proxies /api/* here. Unknown API paths must remain JSON, not fall through to an HTML 404.
  app.use("/api", (_request, response) => {
    response.status(404).json({ error: { code: "NOT_FOUND", message: "API route not found" } });
  });
  const { mountStandaloneShellFallback } = await import("./standalone-storefront.js");
  mountStandaloneShellFallback(app, webDirectory);
}

const server = app.listen(config.port, process.env.QLEAVES_DISPOSABLE_DATA_DIR ? "127.0.0.1" : "0.0.0.0", () => {
  console.log(`QLeaves listening on port ${config.port}`);
});
server.requestTimeout = 30_000;

function shutdown() {
  const deadline = setTimeout(() => process.exit(1), 25_000);
  deadline.unref();
  server.close(async () => {
    try {
      await settleBackgroundWork();
      await closePool();
      clearTimeout(deadline);
    } catch {
      process.exitCode = 1;
    }
  });
}

process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
