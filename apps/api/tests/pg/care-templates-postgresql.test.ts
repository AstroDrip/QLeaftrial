import request from "supertest";
import { afterAll, beforeEach, expect, it } from "vitest";
import { closePool } from "../../src/lib/pg-pool.js";
import { first } from "../../src/lib/db-query.js";
import { createApp } from "../../src/app";
import { loggedInAgent, resetDatabase, seededProduct } from "../helpers";

beforeEach(async () => { await resetDatabase(); });
afterAll(() => closePool());

const base = "/api/v1/admin/care-templates";
const template = { name: "Tropical indoor", light: "Bright indirect light", lightAr: "إضاءة ساطعة غير مباشرة", watering: "Weekly", careLevel: "easy" };

it("requires an admin", async () => {
  await request(createApp()).get(base).expect(401);
  await request(createApp()).post(base).send(template).expect(401);
});

it("creates, lists, edits and deletes, keeping empty fields empty", async () => {
  await seededProduct("house-plant");
  const admin = await loggedInAgent();
  const made = await admin.post(base).send(template).expect(201);
  expect(made.body).toMatchObject({ ...template, soil: null, soilAr: null, handlingNote: null });
  expect((await admin.get(base).expect(200)).body.items).toHaveLength(1);
  const changed = await admin.put(`${base}/${made.body.id}`).send({ ...template, watering: null, soil: "Free draining" }).expect(200);
  expect(changed.body).toMatchObject({ watering: null, soil: "Free draining" });
  await admin.delete(`${base}/${made.body.id}`).expect(204);
  await admin.delete(`${base}/${made.body.id}`).expect(404);
  await admin.put(`${base}/${made.body.id}`).send(template).expect(404);
});

it("rejects a repeated name, an empty template and unknown fields", async () => {
  await seededProduct("house-plant");
  const admin = await loggedInAgent();
  await admin.post(base).send(template).expect(201);
  await admin.post(base).send({ ...template, name: "TROPICAL INDOOR" }).expect(409);
  await admin.post(base).send({ name: "Nothing in it" }).expect(400);
  await admin.post(base).send({ ...template, name: "x2", priceQar: 1 }).expect(400);
});

it("never changes a product by editing or deleting a template", async () => {
  const product = await seededProduct("house-plant");
  const admin = await loggedInAgent();
  const made = await admin.post(base).send(template).expect(201);
  await admin.patch(`/api/v1/admin/products/${product.id}`).send({ light: template.light, watering: template.watering }).expect(200);
  await admin.put(`${base}/${made.body.id}`).send({ ...template, light: "Full sun" }).expect(200);
  await admin.delete(`${base}/${made.body.id}`).expect(204);
  expect(await first(`SELECT "light","watering" FROM public."Product" WHERE "id"=$1`, [product.id])).toEqual({ light: template.light, watering: template.watering });
});
