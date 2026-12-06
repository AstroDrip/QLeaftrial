import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { prisma } from "../src/lib/prisma";
import { loggedInAgent, resetDatabase } from "./helpers";

const draft = { slug: "fixture-article", title: "Fixture article", excerpt: "Fixture excerpt", author: "Fixture editor", topic: "Fixture", language: "en", content: [{ type: "paragraph", text: "Fixture **formatted** content" }], coverId: null, published: false };
describe("blog publication and privacy", () => {
  beforeEach(async () => { await prisma.blogArticle.deleteMany(); await resetDatabase(); });
  it("requires admin authentication for all management operations", async () => {
    const app = request(createApp());
    await app.get("/api/v1/admin/blog").expect(401);
    await app.post("/api/v1/admin/blog").send(draft).expect(401);
    await app.put("/api/v1/admin/blog/missing").send(draft).expect(401);
    await app.delete("/api/v1/admin/blog/missing").expect(401);
    await app.post("/api/v1/admin/blog/missing/images").send({}).expect(401);
  });
  it("keeps drafts private and immediately hides unpublished articles", async () => {
    const admin = await loggedInAgent();
    const created = await admin.post("/api/v1/admin/blog").send(draft).expect(201);
    const publicApi = request(createApp());
    expect((await publicApi.get("/api/v1/blog").expect(200)).body.items).toEqual([]);
    await publicApi.get(`/api/v1/blog/${draft.slug}`).expect(404);
    const published = await admin.put(`/api/v1/admin/blog/${created.body.id}`).send({ ...draft, published: true }).expect(200);
    expect(published.body.publishedAt).toBeTruthy();
    const visible = await publicApi.get(`/api/v1/blog/${draft.slug}`).expect(200);
    expect(visible.headers["cache-control"]).toBe("no-store");
    expect(visible.body.content).toEqual(draft.content);
    await admin.put(`/api/v1/admin/blog/${created.body.id}`).send(draft).expect(200);
    await publicApi.get(`/api/v1/blog/${draft.slug}`).expect(404);
    await admin.delete(`/api/v1/admin/blog/${created.body.id}`).expect(204);
    expect((await admin.get("/api/v1/admin/blog")).body.items).toEqual([]);
  });
  it("protects draft image bytes, validates uploads and rejects foreign image references", async () => {
    const admin = await loggedInAgent();
    const created = await admin.post("/api/v1/admin/blog").send(draft).expect(201);
    const path = `/api/v1/admin/blog/${created.body.id}`;
    await admin.post(`${path}/images`).send({ dataUrl: "data:image/png;base64,aGVsbG8=", alt: "Invalid fixture" }).expect(400);
    const image = await admin.post(`${path}/images`).send({ dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6YJYAAAAASUVORK5CYII=", alt: "Fixture pixel" }).expect(201);
    const imagePath = `/api/v1/blog/images/${image.body.id}`;
    expect(image.body).not.toHaveProperty("source");
    await request(createApp()).get(imagePath).expect(404);
    await admin.get(`/api/v1/admin/blog/images/${image.body.id}`).expect(200);
    await admin.put(path).send({ ...draft, coverId: "foreign-image" }).expect(400);
    await admin.put(path).send({ ...draft, published: true, coverId: image.body.id }).expect(200);
    await request(createApp()).get(imagePath).expect(200);
    await admin.put(path).send({ ...draft, coverId: image.body.id }).expect(200);
    await request(createApp()).get(imagePath).expect(404);
  });
  it("validates formatting and publication metadata and reports slug conflicts", async () => {
    const admin = await loggedInAgent();
    await admin.post("/api/v1/admin/blog").send({ ...draft, published: true, author: "" }).expect(400);
    await admin.post("/api/v1/admin/blog").send({ ...draft, content: [{ type: "html", text: "<script>alert(1)</script>" }] }).expect(400);
    await admin.post("/api/v1/admin/blog").send(draft).expect(201);
    await admin.post("/api/v1/admin/blog").send(draft).expect(409);
  });
});
