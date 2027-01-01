import { afterEach, describe, expect, it, vi } from "vitest";
import { adminApi } from "./admin-api";
import { createProductImageVariants } from "./product-image-variants";

vi.mock("./product-image-variants", () => ({ createProductImageVariants: vi.fn() }));

const fields = {
  name: "New Fern",
  nameAr: "سرخس جديد",
  slug: "new-fern",
  sku: "QL-NF-007",
  description: "A fresh fern for a shaded corner.",
  descriptionAr: "سرخس جديد لزاوية مظللة في المنزل.",
  category: "Indoor",
  categoryAr: "داخلي",
  light: "Low indirect",
  lightAr: "إضاءة منخفضة غير مباشرة",
  priceQar: 90,
  stock: 4,
  imageAltText: "New fern in a pot",
};

describe("admin product image upload orchestration", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("authorizes, uploads, and finalizes both optimized variants with their actual formats", async () => {
    vi.mocked(createProductImageVariants).mockResolvedValue([
      { purpose: "catalog", blob: new Blob(["small"], { type: "image/webp" }), contentType: "image/webp", byteSize: 5, width: 640, height: 480 },
      { purpose: "detail", blob: new Blob(["large"], { type: "image/jpeg" }), contentType: "image/jpeg", byteSize: 5, width: 1400, height: 1050 },
    ]);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ path: "products/staging/id/catalog.webp", token: "catalog-token", uploadUrl: "https://example.supabase.co/catalog?token=one", expiresAt: "2026-09-05T12:00:00Z" }), { status: 201 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ path: "products/staging/id/detail.jpg", token: "detail-token", uploadUrl: "https://example.supabase.co/detail?token=two", expiresAt: "2026-09-05T12:00:00Z" }), { status: 201 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "plant-1", slug: "new-fern", name: "New Fern", priceQar: 90, stock: 4 }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await adminApi.createProductWithImage(
      fields,
      new File(["source"], "fern.png", { type: "image/png" }),
      true,
    );

    expect(result).toMatchObject({ id: "plant-1", slug: "new-fern" });
    expect(fetchMock).toHaveBeenCalledTimes(5);
    const detailAuth = JSON.parse(String((fetchMock.mock.calls[2]?.[1] as RequestInit).body));
    expect(detailAuth.contentType).toBe("image/jpeg");
    const detailUpload = (fetchMock.mock.calls[3]?.[1] as RequestInit).body as FormData;
    expect(detailUpload.get("")).toMatchObject({ name: "detail.jpg", type: "image/jpeg" });
    const finalRequest = fetchMock.mock.calls[4]?.[1] as RequestInit;
    const finalBody = JSON.parse(String(finalRequest.body));
    expect(finalBody.stagedImages).toEqual([
      { stagingPath: "products/staging/id/catalog.webp", purpose: "catalog", contentType: "image/webp", byteSize: 5, width: 640, height: 480 },
      { stagingPath: "products/staging/id/detail.jpg", purpose: "detail", contentType: "image/jpeg", byteSize: 5, width: 1400, height: 1050 },
    ]);
    expect(JSON.stringify(finalBody)).not.toContain("token");
    expect(JSON.stringify(finalBody)).not.toContain("Blob");
  });
});

describe("signed upload transfer protocol", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const variant = { purpose: "catalog" as const, blob: new Blob(["image-bytes"], { type: "image/png" }), contentType: "image/png" as const, byteSize: 11, width: 10, height: 10 };
  const authorization = () => new Response(JSON.stringify({ path: "products/staging/id/catalog.png", token: "secret-token", uploadUrl: "https://example.supabase.co/x?token=secret-token" }), { status: 201 });

  // The same request @supabase/storage-js uploadToSignedUrl makes for a Blob: PUT, multipart, cacheControl first.
  it("sends the image as the file part of a multipart PUT, without overwriting", async () => {
    vi.mocked(createProductImageVariants).mockResolvedValue([variant]);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(authorization())
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "plant-1" }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    await adminApi.createProductWithImage(fields, new File(["source"], "fern.png", { type: "image/png" }), true);

    const transfer = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect(transfer.method).toBe("PUT");
    // No Content-Type: the browser must add the multipart boundary itself.
    expect(transfer.headers).toEqual({ "x-upsert": "false" });
    const form = transfer.body as FormData;
    expect([...form.keys()]).toEqual(["cacheControl", ""]);
    const file = form.get("") as File;
    expect([file.name, file.type, file.size]).toEqual(["catalog.png", "image/png", 11]);
  });

  it("stops without finalizing when storage refuses the transfer, and names no signed URL", async () => {
    vi.mocked(createProductImageVariants).mockResolvedValue([variant]);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(authorization())
      .mockResolvedValueOnce(new Response("refused", { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);

    const failure = await adminApi.createProductWithImage(fields, new File(["source"], "fern.png", { type: "image/png" }), true).then(() => null, (error: Error) => error);

    expect(failure?.message).toBe("The catalog product image upload failed.");
    expect(failure?.message).not.toContain("token");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("admin order bulk deletion", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("deletes the selected orders in one atomic API request", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await adminApi.deleteOrders(["order-1", "order-2"]);

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/admin/orders", expect.objectContaining({
      method: "DELETE",
      body: JSON.stringify({ ids: ["order-1", "order-2"] }),
    }));
  });
});
