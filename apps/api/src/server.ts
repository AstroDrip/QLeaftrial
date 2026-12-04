// Local development only: read apps/api/.env if it exists (it is ignored by Git). Vercel sets its own variables
// and never runs this file.
try { process.loadEnvFile(".env"); } catch { /* no local .env: nothing to load */ }

const { createApp } = await import("./app.js");
const { config } = await import("./config.js");
const { disconnectDatabase } = await import("./lib/prisma.js");
const { settleBackgroundWork } = await import("./lib/after-response.js");

const webDirectory = process.env.QLEAVES_WEB_DIST;
const standalone = webDirectory ? await import("./standalone-storefront.js") : undefined;
const app = createApp({ beforeRoutes: standalone?.setStandaloneHeaders });
if (standalone && webDirectory) standalone.mountStandaloneStorefront(app, webDirectory);
const server = app.listen(config.port, "0.0.0.0", () => {
  console.log(`QLeaves listening on port ${config.port}`);
});
server.requestTimeout = 30_000;

function shutdown() {
  const deadline = setTimeout(() => process.exit(1), 25_000);
  deadline.unref();
  server.close(async () => {
    try {
      await settleBackgroundWork();
      await disconnectDatabase();
      clearTimeout(deadline);
    } catch {
      process.exitCode = 1;
    }
  });
}

process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
