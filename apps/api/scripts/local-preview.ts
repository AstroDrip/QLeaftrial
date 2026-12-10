// Only invoked by backup.ts after it starts and identifies the verified private cluster.
// Never load server.ts (which loads .env) or use production credentials.
import { accessSync, realpathSync } from "node:fs";
import { relative } from "node:path";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import pg from "pg";
import argon2 from "argon2";

import { acceptsLocalPreviewRequest, localPreviewEnvironment, PREVIEW_ORIGIN, PREVIEW_PORT } from "./local-preview-config.js";

/** Replaces only copied authentication secrets, retaining the admin identities and audit links. */
async function resetLocalAuthentication(url: string, dataDir: string): Promise<string> {
  const db = new pg.Client({ connectionString: url, ssl: false, connectionTimeoutMillis: 5000 });
  try {
    await db.connect();
    const { rows: cluster } = await db.query<{ dir: string }>("select current_setting('data_directory') as dir");
    if (cluster.length !== 1 || relative(realpathSync(dataDir), realpathSync(cluster[0].dir)) !== "") throw new Error("Local cluster identity mismatch");
    await db.query("begin");
    const { rows: admins } = await db.query<{ id: string }>('select id from "AdminUser" order by "createdAt", id for update');
    if (!admins.length) throw new Error("No copied admin account to prepare");
    const password = randomBytes(24).toString("base64url");
    for (const [index, admin] of admins.entries()) {
      const hash = await argon2.hash(index === 0 ? password : randomBytes(32).toString("base64url"));
      await db.query('update "AdminUser" set "passwordHash" = $1 where id = $2', [hash, admin.id]);
    }
    await db.query('delete from "Session"');
    await db.query("commit");
    return password;
  } catch (error) {
    await db.query("rollback").catch(() => undefined);
    throw error;
  } finally { await db.end(); }
}

export async function runLocalPreview(url: string, dataDir: string, stopped: Promise<void>): Promise<void> {
  const web = fileURLToPath(new URL("../../web/dist/", import.meta.url));
  accessSync(fileURLToPath(new URL("../../web/dist/index.html", import.meta.url)));
  Object.assign(process.env, localPreviewEnvironment(url, randomBytes(32).toString("hex")));
  // Current integrations all use fetch. Refuse even an accidentally configured provider, not just known hosts.
  globalThis.fetch = async () => { throw new Error("Outbound server HTTP is disabled in local preview"); };
  const password = await resetLocalAuthentication(url, dataDir);
  const { disconnectDatabase } = await import("../src/lib/prisma.js");
  try {
    const { createApp } = await import("../src/app.js");
    const { setStandaloneHeaders, mountStandaloneStorefront } = await import("../src/standalone-storefront.js");
    const { settleBackgroundWork } = await import("../src/lib/after-response.js");
    const app = createApp({ beforeRoutes: app => {
      setStandaloneHeaders(app);
      app.use((req, res, next) => {
        if (!acceptsLocalPreviewRequest(req.get("host"), req.get("origin"))) return void res.status(403).end();
        // The browser can display public production images but cannot fetch/upload to production services.
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Content-Security-Policy", "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.supabase.co; connect-src 'self'; font-src 'self' data:");
        next();
      });
    }});
    mountStandaloneStorefront(app, web);
    const server = app.listen(PREVIEW_PORT, "127.0.0.1");
    try {
      await new Promise<void>((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
      console.log(`PRIVATE LOCAL PREVIEW: ${PREVIEW_ORIGIN}`);
      console.log(`Local admin: ${PREVIEW_ORIGIN}/admin/login — temporary password: ${password}`);
      console.log("Local changes only. Do not use external WhatsApp, email, payment or support links. Press Ctrl+C to stop.");
      await stopped;
    } finally {
      await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
      await settleBackgroundWork();
    }
  } finally { await disconnectDatabase(); }
}
