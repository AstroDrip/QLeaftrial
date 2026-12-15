// The API for the browser journeys (apps/web/e2e), on its own port with its own throwaway PostgreSQL database.
//
//   npx tsx scripts/e2e-server.ts        (Playwright starts it; port 3100)
//
// Safe by construction: it never reads apps/api/.env, every secret it needs is a fake test value, and every request
// the server would make to the outside world is answered here instead:
//   - email (Resend): the request hangs until the server's own timeout, like a slow provider; nothing is sent;
//   - photo storage (Supabase Storage): a small in-memory stand-in on this same port, so real uploads work;
//   - anything else outside this computer: refused.
// The database is rebuilt from the schema at every start and filled with the development catalogue, about a hundred
// extra test plants (some with three photos, care details, outdoor sizes) and thirty test orders.
import { startDisposablePostgres } from "./disposable-postgres.js";
import { closePool } from "../src/lib/pg-pool.js";
import { settleBackgroundWork } from "../src/lib/after-response.js";
import express from "express";

const PORT = 3100;
const cluster = await startDisposablePostgres("qleaves_e2e",54369);
let server: import("node:http").Server | undefined;
let closing: Promise<void> | undefined;
function cleanup(): Promise<void> {
  return closing ??= (async()=>{
    if(server)await new Promise<void>(resolve=>{server!.close(()=>resolve());server!.closeAllConnections();});
    try { await settleBackgroundWork(); await closePool(); } finally { await cluster.close(); }
  })();
}
const stop=()=>{void cleanup().catch(()=>{console.error("Browser test cleanup failed");process.exitCode=1;});};
process.once("SIGINT",stop);
process.once("SIGTERM",stop);
try {
// All DB and provider settings explicitly point to the disposable environment.
Object.assign(process.env, {
  NODE_ENV: "development",
  QLEAVES_DATABASE_PROVIDER: "postgresql",
  QLEAVES_STORAGE_MODE: "mock",
  QLEAVES_DATABASE_CA: "",
  DB_POOL_MAX: "5",
  ALLOW_PRODUCTION_SEED: "false",
  SUPABASE_BLOG_IMAGE_BUCKET: "e2e-blog",
  ALLOWED_ORIGINS: "http://127.0.0.1:4173,http://127.0.0.1:3100",
  EMAIL_PROVIDER_API_KEY: "re_test_e2e_not_a_real_key",
  ORDER_NOTIFICATION_EMAIL: "orders@example.test",
  EMAIL_FROM: "QLeaves Test <test@example.test>",
  // Prevent inherited settings from enabling a real Sheets service account in browser tests.
  GOOGLE_SHEETS_ID: "",
  GOOGLE_SERVICE_ACCOUNT_EMAIL: "",
  GOOGLE_PRIVATE_KEY: "",
  CRON_SECRET: "e2e-cron-secret-not-real-0000",
  PUBLIC_SITE_URL: "http://127.0.0.1:4173",
  SUPABASE_URL: `http://127.0.0.1:${PORT}`,
  SUPABASE_SECRET_KEY: "e2e-fake-storage-key",
  SUPABASE_SERVICE_ROLE_KEY: "",
  SUPABASE_PRODUCT_IMAGE_BUCKET: "e2e-photos",
  RATE_LIMIT_SALT: "e2e-rate-limit-salt-not-real",
  FAWRAN_RECIPIENT_NAME: "E2E test merchant",
  FAWRAN_RECIPIENT_IDENTIFIER: "fixture-only",
  DATABASE_URL: cluster.url,
  DIRECT_URL: cluster.url,
});

// Outgoing requests: storage to the stand-in below, email hangs (until the caller gives up), the rest refused.
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  if (url.origin === `http://127.0.0.1:${PORT}`) return realFetch(input, init);
  if (url.hostname === "api.resend.com") {
    return new Promise<Response>((_, reject) => {
      const signal = init?.signal;
      const fail = () => reject(new DOMException("The operation was aborted.", "AbortError"));
      if (signal?.aborted) fail(); else signal?.addEventListener("abort", fail, { once: true });
    });
  }
  return new Response("Blocked in the e2e server", { status: 503 });
}) as typeof fetch;

// The empty database was built from the immutable SQL history; only synthetic fixture writes follow.
const { seedBrowserFixtures } = await import("./sql-test-fixtures.js");
const db = cluster.client();
try {
  await db.connect();
  const result=await seedBrowserFixtures(db,cluster.identity,process.env.E2E_ADMIN_PASSWORD ?? "taimuomar");
  console.log(`e2e data: ${result.products} products, ${result.orders} orders`);
  if(process.argv.includes("--release1-preview")) {
    const { addReleasePreviewFixtures }=await import("./release1-preview-data.js");
    await addReleasePreviewFixtures(db,cluster.identity);
  }
} finally { await db.end(); }

// The photo storage stand-in (only the calls the API and the admin page make).
const objects = new Map<string, { type: string; bytes: Buffer }>();
const storage = express.Router();
storage.use((request, response, next) => {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Headers", "*");
  response.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  if (request.method === "OPTIONS") return void response.status(204).end();
  next();
});
const objectPath = (request: express.Request, prefix: string) => decodeURIComponent(request.path.slice(prefix.length));
storage.post(/^\/storage\/v1\/object\/upload\/sign\/.+/, (request, response) => {
  const path = objectPath(request, "/storage/v1/object/upload/sign/");
  response.json({ url: `/object/upload/sign/${path}?token=e2e-${Date.now()}` });
});
// The admin page sends the file inside a multipart form (as Supabase accepts it): keep the file part only.
function filePart(body: Buffer, contentType: string): { type: string; bytes: Buffer } {
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType);
  if (!contentType.startsWith("multipart/form-data") || !boundary) return { type: contentType || "application/octet-stream", bytes: body };
  const delimiter = Buffer.from(`--${boundary[1] ?? boundary[2]}`);
  let start = body.indexOf(delimiter);
  while (start !== -1) {
    const next = body.indexOf(delimiter, start + delimiter.length);
    if (next === -1) break;
    const part = body.subarray(start + delimiter.length + 2, next - 2);
    const split = part.indexOf("\r\n\r\n");
    const headers = part.subarray(0, split).toString("utf8");
    const type = /content-type:\s*([^\r\n]+)/i.exec(headers)?.[1]?.trim();
    if (type) return { type, bytes: Buffer.from(part.subarray(split + 4)) };
    start = next;
  }
  return { type: "application/octet-stream", bytes: Buffer.alloc(0) };
}
storage.put(/^\/storage\/v1\/object\/upload\/sign\/.+/, express.raw({ type: () => true, limit: "25mb" }), (request, response) => {
  objects.set(objectPath(request, "/storage/v1/object/upload/sign/"), filePart(request.body as Buffer, request.get("content-type") ?? ""));
  response.json({ Key: objectPath(request, "/storage/v1/object/upload/sign/") });
});
storage.get(/^\/storage\/v1\/object\/public\/.+/, (request, response) => {
  const found = objects.get(objectPath(request, "/storage/v1/object/public/"));
  if (!found) return void response.status(404).end();
  response.type(found.type).send(found.bytes);
});
storage.get(/^\/storage\/v1\/object\/.+/, (request, response) => {
  const found = objects.get(objectPath(request, "/storage/v1/object/"));
  if (!found) return void response.status(404).json({ error: "not_found" });
  response.type(found.type).send(found.bytes);
});
storage.post(/^\/storage\/v1\/object\/(?!list\/).+/, express.raw({ type: () => true, limit: "25mb" }), (request, response) => {
  objects.set(objectPath(request, "/storage/v1/object/"), { type: request.get("content-type") ?? "application/octet-stream", bytes: request.body as Buffer });
  response.json({ Key: objectPath(request, "/storage/v1/object/") });
});
storage.delete(/^\/storage\/v1\/object\/.+/, (request, response) => {
  objects.delete(objectPath(request, "/storage/v1/object/"));
  response.json({});
});

const { createApp } = await import("../src/app.js");
const app = express();
app.use(storage);
app.use(createApp());
server=app.listen(PORT, "127.0.0.1");
await new Promise<void>((resolve,reject)=>{server!.once("listening",resolve);server!.once("error",reject);});
console.log(`QLeaves e2e API on http://127.0.0.1:${PORT}`);
} catch {
  await cleanup().catch(()=>undefined);
  console.error("Browser test server failed to initialize (disposable PostgreSQL only)");
  process.exitCode=1;
}
