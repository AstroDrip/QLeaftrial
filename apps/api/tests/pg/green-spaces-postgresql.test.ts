import request from "supertest";
import { afterAll, beforeEach, expect, it } from "vitest";
import { closePool } from "../../src/lib/pg-pool.js";
import { execute } from "../../src/lib/db-query.js";
import { createApp } from "../../src/app";
import { loggedInAgent, resetDatabase, seededProduct } from "../helpers";

beforeEach(async () => { await resetDatabase(); await execute('DELETE FROM public."BlogArticle"'); });
afterAll(() => closePool());

const project = { sector: "office", location: "West Bay", client: "", completedOn: "2026-11", plantCount: 40, titleAr: "مكتب أخضر", excerptAr: "نباتات للمكتب", productIds: [] as string[], beforeId: null as string | null, afterId: null as string | null };
const entry = { slug: "west-bay-office", title: "West Bay office", excerpt: "Plants for a busy floor.", author: "", topic: "", language: "en", content: [], coverId: null, published: false, kind: "project", featured: true, project };
const photo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAX+XDSwAAAABJRU5ErkJggg==";

it("publishes a project only with a cover, and shows it to readers of both languages with the plants used", async () => {
  const product = await seededProduct("house-plant");
  const app = createApp();
  const admin = await loggedInAgent();
  const made = await admin.post("/api/v1/admin/blog").send({ ...entry, project: { ...project, productIds: [product.id, "gone"] } }).expect(201);
  const url = `/api/v1/admin/blog/${made.body.id}`;
  const body = { ...entry, project: made.body.project };
  await admin.put(url).send({ ...body, published: true }).expect(400);
  const cover = (await admin.post(`${url}/images`).send({ dataUrl: photo, alt: "Finished floor" }).expect(201)).body.id;
  await admin.put(url).send({ ...body, coverId: cover, published: true }).expect(200);
  for (const language of ["en", "ar"]) {
    const list = await request(app).get(`/api/v1/blog?language=${language}`).expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ kind: "project", featured: true, project: { titleAr: "مكتب أخضر", plantCount: 40 } });
  }
  const read = await request(app).get("/api/v1/blog/west-bay-office").expect(200);
  expect(read.body.plants.map((plant: { slug: string }) => plant.slug)).toEqual([product.slug]);
});

it("keeps stories as before and rejects project details that do not fit", async () => {
  await seededProduct("house-plant");
  const app = createApp();
  const admin = await loggedInAgent();
  const story = { slug: "care", title: "Care", excerpt: "Short", author: "QLeaves", topic: "", language: "en", content: [{ type: "paragraph", text: "Water weekly." }], coverId: null, published: true };
  const made = await admin.post("/api/v1/admin/blog").send(story).expect(201);
  expect(made.body).toMatchObject({ kind: "story", featured: false, project: null });
  expect((await request(app).get("/api/v1/blog?language=ar").expect(200)).body.items).toHaveLength(0);
  await admin.post("/api/v1/admin/blog").send({ ...entry, project: null }).expect(400);
  await admin.post("/api/v1/admin/blog").send({ ...story, slug: "other", project }).expect(400);
  await admin.post("/api/v1/admin/blog").send({ ...entry, project: { ...project, beforeId: "a", afterId: null } }).expect(400);
});

it("deletes an unused photo but not one the entry shows", async () => {
  await seededProduct("house-plant");
  const admin = await loggedInAgent();
  const made = await admin.post("/api/v1/admin/blog").send(entry).expect(201);
  const url = `/api/v1/admin/blog/${made.body.id}`;
  const cover = (await admin.post(`${url}/images`).send({ dataUrl: photo, alt: "Cover" }).expect(201)).body.id;
  const spare = (await admin.post(`${url}/images`).send({ dataUrl: photo, alt: "Spare" }).expect(201)).body.id;
  await admin.put(url).send({ ...entry, coverId: cover }).expect(200);
  await admin.delete(`${url}/images/${cover}`).expect(409);
  await admin.delete(`${url}/images/${spare}`).expect(204);
  await admin.delete(`${url}/images/${spare}`).expect(404);
});
