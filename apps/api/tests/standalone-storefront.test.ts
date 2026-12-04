import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { expect, it } from "vitest";
import { createApp } from "../src/app";
import { mountStandaloneStorefront, setStandaloneHeaders } from "../src/standalone-storefront";

it("serves direct SPA routes and static assets alongside the API", async () => {
  const directory = mkdtempSync(join(tmpdir(), "qleaves-standalone-"));
  try {
    mkdirSync(join(directory, "assets"));
    mkdirSync(join(directory, "media", "plants"), { recursive: true });
    writeFileSync(join(directory, "index.html"), "<title>QLeaves fixture</title>");
    writeFileSync(join(directory, "assets", "index-hash.js"), "export {};");
    writeFileSync(join(directory, "media", "plants", "schefflera-640.webp"), "fixture");
    const app = createApp({ beforeRoutes: setStandaloneHeaders });
    mountStandaloneStorefront(app, directory);
    for (const path of ["/", "/shop", "/plants/dieffenbachia-upright", "/admin"]) {
      await request(app).get(path).expect(200).expect("Cache-Control", "no-cache").expect(/QLeaves fixture/);
    }
    await request(app).get("/assets/index-hash.js").expect(200).expect("Cache-Control", /immutable/);
    await request(app).get("/assets/missing.js").expect(404);
    await request(app).get("/media/plants/house-plant.jpg").expect(200).expect("Content-Type", /image\/webp/);
    await request(app).get("/api/v1/missing").expect(404).expect("Content-Type", /json/);
    await request(app).get("/api/v1/health").expect(200).expect("X-Content-Type-Options", "nosniff");
    expect((await request(app).get("/invoice/test")).headers["referrer-policy"]).toBe("no-referrer");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
