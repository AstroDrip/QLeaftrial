import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { buildPublicCatalogue } from "../src/lib/catalogue";
import { loggedInAgent, resetDatabase, seededProduct } from "./helpers";

describe("retired space classifications", () => {
  beforeEach(resetDatabase);
  it("does not expose spaces or filter by a legacy space parameter", async () => {
    const product = await seededProduct("house-plant");
    const admin = await loggedInAgent();
    const path = `/api/v1/admin/product-spaces/${product.id}`;
    await admin.get(path).expect(404);
    await admin.put(path).send({ spaces: ["desk"] }).expect(404);
    const app = createApp();
    const normal = await request(app).get("/api/v1/products").expect(200);
    const legacy = await request(app).get("/api/v1/products?space=desk").expect(200);
    expect(legacy.body.items.map((item: { id: string }) => item.id)).toEqual(normal.body.items.map((item: { id: string }) => item.id));
    expect(legacy.body.items.find((item: { id: string }) => item.id === product.id)).not.toHaveProperty("spaces");
    const catalogue = await buildPublicCatalogue();
    expect(catalogue.products.find(item => item.id === product.id)).not.toHaveProperty("spaces");
  });
});
