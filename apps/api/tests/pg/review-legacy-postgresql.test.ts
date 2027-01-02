import { createCipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { closePool } from "../../src/lib/pg-pool.js";
import { execute, first, rows } from "../../src/lib/db-query.js";
import { linkSigningKey } from "../../src/lib/rate-limit.js";
import { createApp } from "../../src/app";
import { deliverNotification } from "../../src/modules/notifications/outbox";
import { loggedInAgent, resetDatabase, seededProduct, validOrder } from "../helpers";

// Per-plant links and emails issued before order-level reviews must keep working.
beforeEach(async () => { delete process.env.EMAIL_PROVIDER_API_KEY; await resetDatabase(); });
afterEach(() => { vi.unstubAllGlobals(); delete process.env.EMAIL_PROVIDER_API_KEY; delete process.env.ORDER_NOTIFICATION_EMAIL; });
afterAll(() => closePool());

const digest = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");
function seal(token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", createHash("sha256").update(linkSigningKey(), "utf8").digest(), iv);
  const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

/** A two-plant order as the previous release left it: delivered, with a link per plant and one queued email. */
async function deliveredBeforeUpgrade() {
  await seededProduct("house-plant");
  const products = await rows<{ id: string }>(`SELECT "id" FROM public."Product" WHERE "published" AND "priceQar">0 ORDER BY "slug" LIMIT 2`);
  const app = createApp();
  const placed = await request(app).post("/api/v1/orders").set("Idempotency-Key", `legacy-${randomUUID()}`)
    .send(validOrder({ items: products.map((p) => ({ productId: p.id, quantity: 1 })) })).expect(201);
  const orderId = placed.body.id as string;
  await execute(`UPDATE public."Order" SET "status"='DELIVERED' WHERE "id"=$1`, [orderId]);
  const lines = await rows<{ id: string; productId: string }>(`SELECT "id","productId" FROM public."OrderItem" WHERE "orderId"=$1 ORDER BY "id"`, [orderId]);
  const links = [];
  for (const line of lines) {
    const token = randomBytes(32).toString("base64url"); const id = randomUUID();
    await execute(`INSERT INTO public."ReviewInvitation" ("id","orderItemId","tokenHash","tokenCipher","expiresAt","updatedAt") VALUES ($1,$2,$3,$4,(now() AT TIME ZONE 'utc') + interval '30 days',now())`, [id, line.id, digest(token), seal(token)]);
    links.push({ inviteId: id, token, ...line });
  }
  const jobId = randomUUID();
  await execute(`INSERT INTO public."NotificationOutbox" ("id","dedupeKey","orderId","eventType","recipient","status","nextAttemptAt","updatedAt") VALUES ($1,$2,$3,'REVIEW_INVITE','aisha@example.com','PENDING',(now() AT TIME ZONE 'utc') - interval '1 minute',now())`,
    [jobId, `review-batch:${links.map((l) => l.inviteId).join(",")}`, orderId]);
  const admin = await loggedInAgent();
  const status = (value: string) => admin.patch(`/api/v1/admin/orders/${orderId}/status`).send({ status: value }).expect(200);
  return { app, orderId, links, jobId, status };
}
const review = (token: string) => ({ token, rating: 5, body: "A lovely healthy plant, thank you." });

it("opens and submits a link the customer already has", async () => {
  const { app, links } = await deliveredBeforeUpgrade();
  const seen = await request(app).post("/api/v1/review-invitations/inspect").send({ token: links[0].token }).expect(200);
  expect(seen.body.products).toHaveLength(1);
  await request(app).post("/api/v1/review-invitations/submit").send(review(links[0].token)).expect(201);
  await request(app).post("/api/v1/review-invitations/submit").send(review(links[0].token)).expect(409);
  expect(await first(`SELECT "productId","orderItemId","orderId" FROM public."Review"`)).toEqual({ productId: links[0].productId, orderItemId: links[0].id, orderId: null });
});

it("still sends an email queued before the upgrade", async () => {
  const { jobId, links } = await deliveredBeforeUpgrade();
  process.env.EMAIL_PROVIDER_API_KEY = "re_test_legacy";
  process.env.ORDER_NOTIFICATION_EMAIL = "admin@example.test";
  let html = "";
  vi.stubGlobal("fetch", vi.fn(async (_url: unknown, init?: RequestInit) => { html = JSON.parse(String(init?.body)).html; return new Response(JSON.stringify({ id: "mail" }), { status: 200 }); }));
  expect(await deliverNotification(jobId)).toBe("sent");
  for (const link of links) expect(html).toContain(link.token);
});

it("revokes old links on reopen and asks only about plants not yet reviewed", async () => {
  const { app, links, status } = await deliveredBeforeUpgrade();
  await request(app).post("/api/v1/review-invitations/submit").send(review(links[0].token)).expect(201);
  await status("PENDING");
  await execute(`UPDATE public."Order" SET "deliveryChargePending"=false, "deliveryFeeConfirmedAt"=COALESCE("deliveryFeeConfirmedAt", now())`);
  await status("DELIVERED");
  await request(app).post("/api/v1/review-invitations/inspect").send({ token: links[1].token }).expect(410);
  expect(await rows(`SELECT 1 FROM public."OrderReviewInvitation" WHERE "revokedAt" IS NULL`)).toHaveLength(1);
  const invite = await first<{ tokenCipher: string }>(`SELECT "tokenCipher" FROM public."OrderReviewInvitation"`);
  const { createDecipheriv } = await import("node:crypto");
  const [, iv, tag, data] = invite!.tokenCipher.split(".");
  const open = createDecipheriv("aes-256-gcm", createHash("sha256").update(linkSigningKey(), "utf8").digest(), Buffer.from(iv, "base64url"));
  open.setAuthTag(Buffer.from(tag, "base64url"));
  const token = Buffer.concat([open.update(Buffer.from(data, "base64url")), open.final()]).toString("utf8");
  const seen = await request(app).post("/api/v1/review-invitations/inspect").send({ token }).expect(200);
  expect(seen.body.products).toHaveLength(1);
  await request(app).post("/api/v1/review-invitations/submit").send(review(token)).expect(201);
  expect(await rows(`SELECT "productId" FROM public."ReviewProduct"`)).toEqual([{ productId: links[1].productId }]);
});

it("keeps the new review tables closed to public API roles", async () => {
  const open = await rows(`SELECT relname FROM pg_class WHERE relname IN ('ReviewProduct','OrderReviewInvitation') AND NOT relrowsecurity`);
  expect(open).toEqual([]);
});
