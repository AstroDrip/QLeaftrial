import { fixtureCount } from "./sql-fixtures.js";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { buildPublicCatalogue } from "../src/lib/catalogue";
import { loggedInAgent, resetDatabase, seededProduct } from "./helpers";

describe("shared space classifications", () => {
  beforeEach(resetDatabase);
  it("preserves a single product across multiple spaces and exports the same classifications", async () => {
    const product = await seededProduct("house-plant");
    const count = await fixtureCount("SELECT count(*) FROM public.\"Product\"",[]);
    const admin = await loggedInAgent();
    const path = `/api/v1/admin/product-spaces/${product.id}`;
    await request(createApp()).put(path).send({ spaces: ["desk"] }).expect(401);
    await admin.put(path).send({ spaces: ["unsupported"] }).expect(400);
    await admin.put(path).send({ spaces: ["desk", "shelf", "desk"] }).expect(200);
    expect((await admin.get(path)).body.spaces.sort()).toEqual(["desk", "shelf"]);
    expect(await fixtureCount("SELECT count(*) FROM public.\"Product\"",[])).toBe(count);
    for (const space of ["desk", "shelf"]) {
      const result = await request(createApp()).get(`/api/v1/products?space=${space}`).expect(200);
      expect(result.body.items.map((item: { id: string }) => item.id)).toContain(product.id);
    }
    expect((await request(createApp()).get("/api/v1/products?space=floor")).body.items).toEqual([]);
    const catalogue = await buildPublicCatalogue();
    expect(catalogue.products.find(item => item.id === product.id)?.spaces?.sort()).toEqual(["desk", "shelf"]);
    await admin.put(path).send({ spaces: [] }).expect(200);
    expect(await fixtureCount("SELECT count(*) FROM public.\"ProductSpace\" WHERE \"productId\" IS NOT DISTINCT FROM $1",[product.id])).toBe(0);
  });
});
