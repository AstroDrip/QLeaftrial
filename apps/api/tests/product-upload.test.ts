import { first } from "../src/lib/db-query.js";
import type { ProductRow } from "../src/lib/db-rows.js";
import { attachOptional, withMedia } from "./sql-fixtures.js";
import { closePool } from "../src/lib/pg-pool.js";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { validateStagedImage } from "../src/modules/admin/product-upload.service";
import { loggedInAgent, resetDatabase } from "./helpers";

const ONE_PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z2S8AAAAASUVORK5CYII=",
  "base64",
);

const stagedImage = {
  stagingPath: "products/staging/550e8400-e29b-41d4-a716-446655440000/catalog.png",
  purpose: "catalog" as const,
  contentType: "image/png" as const,
  byteSize: ONE_PIXEL_PNG.length,
  width: 1,
  height: 1,
};

const stagedImages = [
  stagedImage,
  {
    ...stagedImage,
    stagingPath: "products/staging/6ba7b810-9dad-41d1-80b4-00c04fd430c8/detail.png",
    purpose: "detail" as const,
  },
];

const newProduct = {
  name: "Direct Fern",
  nameAr: "سرخس مباشر",
  slug: "direct-fern",
  sku: "QL-DF-100",
  description: "A production-ready fern with responsive images.",
  descriptionAr: "سرخس جاهز للعرض مع صور متجاوبة.",
  category: "Indoor",
  categoryAr: "نباتات داخلية",
  light: "Low indirect",
  lightAr: "إضاءة منخفضة غير مباشرة",
  priceQar: 110,
  costPrice: 45,
  imageAltText: "Direct fern in an olive planter",
};

describe("signed product uploads", () => {
  beforeEach(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await resetDatabase();
    vi.stubEnv("QLEAVES_STORAGE_MODE", "mock");
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_must_never_leave_server");
    vi.stubEnv("SUPABASE_PRODUCT_IMAGE_BUCKET", "product-images");
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await closePool();
  });

  it("requires an authenticated administrator", async () => {
    const response = await request(createApp())
      .post("/api/v1/admin/product-uploads")
      .send({ purpose: "catalog", contentType: "image/webp", byteSize: 1000, width: 640, height: 480 });

    expect(response.status).toBe(401);
  });

  it("authorizes a random short-lived upload without returning the server key", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      url: "/storage/v1/object/upload/sign/product-images/products/staging/random/catalog.webp?token=signed_upload_token",
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await (await loggedInAgent())
      .post("/api/v1/admin/product-uploads")
      .send({ purpose: "catalog", contentType: "image/webp", byteSize: 1000, width: 640, height: 480 });

    expect(response.status).toBe(201);
    expect(response.body).toEqual(expect.objectContaining({
      path: expect.stringMatching(/^products\/staging\/[0-9a-f-]+\/catalog\.webp$/),
      token: "signed_upload_token",
      uploadUrl: expect.stringMatching(/^https:\/\/example\.supabase\.co\/storage\/v1\/object\/upload\/sign\//),
      expiresAt: expect.any(String),
    }));
    expect(JSON.stringify(response.body)).not.toContain("sb_secret_");
    expect(JSON.stringify(fetchMock.mock.calls)).toContain("sb_secret_must_never_leave_server");
  });

  it("rejects a staged object whose bytes disagree with its MIME type", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("plain text", {
      status: 200,
      headers: { "Content-Type": "image/png" },
    })));

    await expect(validateStagedImage({ ...stagedImage, byteSize: 10 }))
      .rejects.toMatchObject({ code: "INVALID_PRODUCT_IMAGE" });
  });

  it("checks actual dimensions instead of trusting browser metadata", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(ONE_PIXEL_PNG, {
      status: 200,
      headers: { "Content-Type": "image/png" },
    })));

    await expect(validateStagedImage({ ...stagedImage, width: 640, height: 480 }))
      .rejects.toMatchObject({ code: "INVALID_PRODUCT_IMAGE" });
  });

  it("reports a storage MIME mismatch without logging paths or tokens", async () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(ONE_PIXEL_PNG, { headers: { "Content-Type": "image/jpeg" } })));
      await expect(validateStagedImage(stagedImage)).rejects.toMatchObject({ code: "INVALID_PRODUCT_IMAGE", message: expect.stringContaining("storage content type") });
      const logged = JSON.stringify(warning.mock.calls);
      expect(logged).toContain("product-image-metadata-mismatch");
      expect(logged).not.toContain(stagedImage.stagingPath);
      expect(logged).not.toContain("sb_secret");
    } finally { warning.mockRestore(); }
  });

  it.each([
    ["JPEG", "image/jpeg", "jpg", "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAARABcDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDMooorhPhwooooAKKKKACiiigD/9k="],
    ["lossy WebP", "image/webp", "webp", "UklGRkYAAABXRUJQVlA4IDoAAAAQAwCdASoXABEAPm0ylUekIyIhKAgAgA2JZQB2AACAoKAA/ubO3/XeLSjX//0Yf/jSP+NI+HMAAAAA"],
    ["lossless WebP", "image/webp", "webp", "UklGRh4AAABXRUJQVlA4TBEAAAAvFgAEAAdQ0FIUqv+BiOh/AAA="],
    ["extended alpha WebP", "image/webp", "webp", "UklGRmoAAABXRUJQVlA4WAoAAAAQAAAAFgAAEAAAQUxQSAoAAAABB1CyiAhERP8DVlA4IDoAAAAQAwCdASoXABEAPm0ylUekIyIhKAgAgA2JZQB2AACAoKAA/ubO3/XeLSjX//0Yf/jSP+NI+HMAAAAA"],
  ] as const)("accepts genuine %s bytes and dimensions", async (_label, contentType, extension, encoded) => {
    const bytes = Buffer.from(encoded, "base64");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(bytes, { headers: { "Content-Type": contentType } })));
    const metadata = { ...stagedImage, stagingPath: stagedImage.stagingPath.replace(/\.png$/, `.${extension}`), contentType, byteSize: bytes.length, width: 23, height: 17 };
    await expect(validateStagedImage(metadata)).resolves.toMatchObject({ ...metadata, extension, bytes });
  });

  it("accepts a staged image only when bytes, signature, MIME, and dimensions agree", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(ONE_PIXEL_PNG, {
      status: 200,
      headers: { "Content-Type": "image/png" },
    })));

    const validated = await validateStagedImage(stagedImage);

    expect(validated).toMatchObject({ ...stagedImage, bytes: ONE_PIXEL_PNG });
  });

  it("finalizes both variants and persists their responsive metadata", async () => {
    const agent = await loggedInAgent();
    vi.stubEnv("QLEAVES_STORAGE_MODE", "mock");
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      if (!init?.method) {
        return Promise.resolve(new Response(ONE_PIXEL_PNG, {
          status: 200,
          headers: { "Content-Type": "image/png" },
        }));
      }
      return Promise.resolve(new Response(null, { status: 200 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await agent.post("/api/v1/admin/products").send({
      ...newProduct,
      stagedImages,
    });

    expect(response.status).toBe(201);
    const stored = await attachOptional(first<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",[newProduct.slug]),withMedia);
    expect(stored?.media).toMatchObject([
      { purpose: "catalog", width: 1, height: 1, altText: newProduct.imageAltText },
      { purpose: "detail", width: 1, height: 1, altText: newProduct.imageAltText },
    ]);
    const publicResponse = await request(createApp()).get(`/api/v1/products/${newProduct.slug}`);
    expect(publicResponse.body.media).toMatchObject([
      { purpose: "catalog", width: 1, height: 1 },
      { purpose: "detail", width: 1, height: 1 },
    ]);
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "DELETE")).toHaveLength(2);
  });

  it("rejects the Base64 compatibility input in PostgreSQL mode", async () => {
    const agent = await loggedInAgent();
    vi.stubEnv("QLEAVES_STORAGE_MODE", "mock");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await agent.post("/api/v1/admin/products").send({
      ...newProduct,
      imageDataUrl: `data:image/png;base64,${ONE_PIXEL_PNG.toString("base64")}`,
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("removes copied final objects when database creation fails", async () => {
    const agent = await loggedInAgent();
    vi.stubEnv("QLEAVES_STORAGE_MODE", "mock");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      if (!init?.method) {
        return Promise.resolve(new Response(ONE_PIXEL_PNG, {
          status: 200,
          headers: { "Content-Type": "image/png" },
        }));
      }
      return Promise.resolve(new Response(null, { status: 200 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await agent.post("/api/v1/admin/products").send({
      ...newProduct,
      slug: "house-plant",
      sku: "QL-DUPLICATE-SLUG",
      stagedImages,
    });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("PRODUCT_IDENTITY_CONFLICT");
    const deletedUrls = fetchMock.mock.calls
      .filter(([, init]) => init?.method === "DELETE")
      .map(([url]) => String(url));
    expect(deletedUrls).toHaveLength(2);
    expect(deletedUrls.every((url) => url.includes("/products/house-plant/"))).toBe(true);
    expect(deletedUrls.some((url) => url.includes("/products/staging/"))).toBe(false);
  });
});
