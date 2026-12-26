import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { execute } from "../src/lib/db-query.js";
import { loggedInAgent, resetDatabase, seededProduct } from "./helpers";

const photo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAX+XDSwAAAABJRU5ErkJggg==";
const entry = { slug: "cleanup", title: "Cleanup", excerpt: "", author: "", topic: "", language: "en", content: [], coverId: null, published: false };

beforeEach(async () => { await resetDatabase(); await execute('DELETE FROM public."BlogArticle"'); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("removes the stored file when a photo, or a whole entry, is deleted", async () => {
  await seededProduct("house-plant");
  const admin = await loggedInAgent();
  const url = `/api/v1/admin/blog/${(await admin.post("/api/v1/admin/blog").send(entry).expect(201)).body.id}`;
  vi.stubEnv("QLEAVES_STORAGE_MODE", "mock");
  vi.stubEnv("SUPABASE_PRODUCT_IMAGE_BUCKET", "product-images");
  vi.stubEnv("SUPABASE_BLOG_IMAGE_BUCKET", "blog-private");
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_test");
  const calls: { method: string; url: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (target: unknown, init?: RequestInit) => {
    calls.push({ method: init?.method ?? "GET", url: String(target) });
    return new Response(JSON.stringify({ public: false }), { status: 200 });
  }));
  const first = (await admin.post(`${url}/images`).send({ dataUrl: photo, alt: "One" }).expect(201)).body.id;
  await admin.post(`${url}/images`).send({ dataUrl: photo, alt: "Two" }).expect(201);
  const stored = calls.filter((call) => call.method === "POST").map((call) => call.url);
  await admin.delete(`${url}/images/${first}`).expect(204);
  expect(calls.filter((call) => call.method === "DELETE").map((call) => call.url)).toEqual([stored[0]]);
  await admin.delete(url).expect(204);
  expect(calls.filter((call) => call.method === "DELETE").map((call) => call.url)).toEqual(stored);
});
