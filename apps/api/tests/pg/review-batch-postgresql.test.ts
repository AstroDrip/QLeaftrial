import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closePool } from "../../src/lib/pg-pool.js";
import { execute, first, rows } from "../../src/lib/db-query.js";
import { createApp } from "../../src/app";
import { deliverNotification } from "../../src/modules/notifications/outbox";
import { loggedInAgent, resetDatabase, seededProduct, validOrder } from "../helpers";

type Job = { id: string; dedupeKey: string; status: string };
type Mail = { key: string; to: string[]; subject: string; html: string; text: string };
let mails: Mail[] = [];

beforeEach(async () => { delete process.env.EMAIL_PROVIDER_API_KEY; await resetDatabase(); mails = []; });
afterEach(() => { vi.unstubAllGlobals(); delete process.env.EMAIL_PROVIDER_API_KEY; delete process.env.ORDER_NOTIFICATION_EMAIL; });
afterAll(() => closePool());

async function delivered(plants: number) {
  await seededProduct("house-plant");
  const products = await rows<{ id: string; name: string }>(`SELECT "id","name" FROM public."Product" WHERE "priceQar">0 AND "published" ORDER BY "slug" LIMIT $1`, [plants]);
  expect(products).toHaveLength(plants);
  const app = createApp();
  const placed = await request(app).post("/api/v1/orders").set("Idempotency-Key", `batch-${randomUUID()}`)
    .send(validOrder({ items: products.map((p) => ({ productId: p.id, quantity: 1 })) })).expect(201);
  const admin = await loggedInAgent();
  const url = `/api/v1/admin/orders/${placed.body.id}`;
  const status = (value: string) => admin.patch(`${url}/status`).send({ status: value }).expect(200);
  await status("DELIVERED");
  return { app, admin, url, status, products };
}

const jobs = () => rows<Job>(`SELECT "id","dedupeKey","status" FROM public."NotificationOutbox" WHERE "eventType"='REVIEW_INVITE' ORDER BY "createdAt","id"`);
const items = () => rows<{ id: string; productId: string; quantity: number }>(`SELECT "id","productId","quantity" FROM public."OrderItem" ORDER BY "createdAt","id"`);

async function send(job: Job, responseStatus = 200) {
  process.env.EMAIL_PROVIDER_API_KEY = "re_test_batch";
  process.env.ORDER_NOTIFICATION_EMAIL = "admin@example.test";
  vi.stubGlobal("fetch", vi.fn(async (_url: unknown, init?: RequestInit) => {
    const headers = init?.headers as Record<string, string>;
    mails.push({ key: headers["Idempotency-Key"], ...JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify({ id: "mail-1" }), { status: responseStatus });
  }));
  await execute(`UPDATE public."NotificationOutbox" SET "status"='PENDING',"nextAttemptAt"=(now() AT TIME ZONE 'utc') - interval '1 minute' WHERE "id"=$1`, [job.id]);
  return deliverNotification(job.id);
}
const tokens = (mail: Mail) => [...new Set([...mail.html.matchAll(/\/review#token=([A-Za-z0-9_-]+)/g)].map((m) => m[1]))];

describe("batched review email", () => {
  it("sends one bilingual email with a separate working link for each plant", async () => {
    const { app, products } = await delivered(3);
    const queued = await jobs();
    expect(queued).toHaveLength(1);
    expect(await send(queued[0])).toBe("sent");
    expect(mails).toHaveLength(1);
    expect(mails[0].to).toEqual(["aisha@example.com"]);
    expect(mails[0].key.length).toBeLessThanOrEqual(256);
    expect(mails[0].html).toContain('dir="rtl"');
    const links = tokens(mails[0]);
    expect(links).toHaveLength(3);
    for (const token of links) expect(mails[0].text).toContain(token);
    const named = [];
    for (const token of links) named.push((await request(app).post("/api/v1/review-invitations/inspect").send({ token }).expect(200)).body.product.name);
    expect(named.sort()).toEqual(products.map((p) => p.name).sort());

    await request(app).post("/api/v1/review-invitations/submit").send({ token: links[0], rating: 5, body: "A lovely healthy plant, thank you." }).expect(201);
    expect(await rows(`SELECT 1 FROM public."Review"`)).toHaveLength(1);
    await request(app).post("/api/v1/review-invitations/inspect").send({ token: links[1] }).expect(200);
    expect(await rows(`SELECT 1 FROM public."ReviewInvitation" WHERE "sentAt" IS NOT NULL`)).toHaveLength(3);
  });

  it("uses one link for a one-plant order", async () => {
    await delivered(1);
    await send((await jobs())[0]);
    expect(tokens(mails[0])).toHaveLength(1);
  });

  it("fits the largest order (50 lines) in one job and one email", async () => {
    const { status } = await delivered(1);
    await status("PENDING");
    await execute(`INSERT INTO public."OrderItem" ("id","orderId","productId","productName","sku","unitPriceQar","quantity")
      SELECT gen_random_uuid()::text,"orderId","productId","productName","sku","unitPriceQar",1 FROM public."OrderItem", generate_series(1,49)`);
    await status("DELIVERED");
    const latest = (await jobs()).at(-1)!;
    expect(latest.dedupeKey.split(",")).toHaveLength(50);
    expect(await send(latest)).toBe("sent");
    expect(tokens(mails[0])).toHaveLength(50);
    expect(mails[0].key.length).toBeLessThanOrEqual(256);
  });

  it("retries with the same key and does not send again once sent", async () => {
    await delivered(2);
    const [job] = await jobs();
    expect(await send(job, 500)).toBe("retry");
    expect(await send(job)).toBe("sent");
    expect(mails[1].key).toBe(mails[0].key);
    expect(mails[1].html).toBe(mails[0].html);
    expect(await send(job)).toBe("sent");
    expect(mails).toHaveLength(2);
  });

  it("never lets a batch from an earlier delivery send the new links", async () => {
    const { status } = await delivered(2);
    const [old] = await jobs();
    await status("PENDING");
    await status("DELIVERED");
    const queued = await jobs();
    expect(queued).toHaveLength(2);
    expect(await send(old)).toBe("sent");
    expect(mails).toHaveLength(0);
    await send(queued.find((job) => job.id !== old.id)!);
    expect(tokens(mails[0])).toHaveLength(2);
  });

  it("still delivers a per-item job queued before this change", async () => {
    await delivered(1);
    const [job] = await jobs();
    const invite = await first<{ id: string }>(`SELECT "id" FROM public."ReviewInvitation"`);
    const legacy = { ...job, dedupeKey: `review-invitation:${invite!.id}` };
    await execute(`UPDATE public."NotificationOutbox" SET "dedupeKey"=$1 WHERE "id"=$2`, [legacy.dedupeKey, job.id]);
    expect(await send(legacy)).toBe("sent");
    expect(mails[0].key).toBe(`qleaves-${legacy.dedupeKey}`);
    expect(mails[0].subject).toBe("How is your QLeaves plant doing?");
  });
});

describe("accepting an edited, reopened order", () => {
  it("keeps unchanged and re-quantified lines, so their reviews stay linked", async () => {
    const { app, admin, url, status } = await delivered(3);
    await send((await jobs())[0]);
    const links = tokens(mails[0]);
    for (const token of links.slice(0, 2)) await request(app).post("/api/v1/review-invitations/submit").send({ token, rating: 4, body: "Arrived well and looks great." }).expect(201);
    const before = await items();
    await status("PENDING");
    await admin.post(`${url}/accept-edited`).send({ items: before.map((line, i) => ({ orderItemId: line.id, productId: line.productId, quantity: i === 0 ? 2 : 1, included: true })) }).expect(200);
    expect(await items()).toEqual(before.map((line, i) => ({ ...line, quantity: i === 0 ? 2 : 1 })));
    expect(await rows(`SELECT 1 FROM public."Review" WHERE "orderItemId" IS NOT NULL`)).toHaveLength(2);
    await status("DELIVERED");
    const latest = (await jobs()).at(-1)!;
    await send(latest);
    expect(tokens(mails.at(-1)!)).toHaveLength(1);
  });

  it("still drops removed lines and recreates replaced ones", async () => {
    const { admin, url, status, products } = await delivered(2);
    const spare = await first<{ id: string }>(`SELECT "id" FROM public."Product" WHERE "priceQar">0 AND "published" AND NOT ("id"=ANY($1::text[])) LIMIT 1`, [products.map((p) => p.id)]);
    const before = await items();
    await status("PENDING");
    await admin.post(`${url}/accept-edited`).send({ items: [
      { orderItemId: before[0].id, productId: spare!.id, quantity: 1, included: true },
      { orderItemId: before[1].id, productId: before[1].productId, quantity: 1, included: false },
    ] }).expect(200);
    const after = await items();
    expect(after).toHaveLength(1);
    expect(after[0].productId).toBe(spare!.id);
    expect(before.map((line) => line.id)).not.toContain(after[0].id);
  });
});
