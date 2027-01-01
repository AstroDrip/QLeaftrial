import { closePool } from "../src/lib/pg-pool.js";
import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { classifyStorageNetworkError, classifyStorageResponse, missingStorageSettings } from "../src/modules/admin/product-upload-diagnostics";
import { loggedInAgent, resetDatabase } from "./helpers";

const metadata = { purpose: "catalog", contentType: "image/webp", byteSize: 1000, width: 640, height: 480 };
const SECRET = "sb_secret_must_never_appear";
const LEGACY = "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.signature";
const RAW = "raw upstream words about products/staging/x/catalog.webp token=signed_token_value";

const reply = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });

describe("storage failure classification", () => {
  it.each([
    ["missing Authorization header", 400, { statusCode: "400", error: "Error", message: "headers must have required property 'authorization'" }, "AUTHORIZATION_HEADER_MISSING"],
    ["opaque key sent as a JWT", 400, { statusCode: "403", code: "AccessDenied", message: "Invalid Compact JWS" }, "CREDENTIAL_NOT_A_JWT"],
    ["invalid JWT", 400, { statusCode: "403", code: "InvalidJWT" }, "CREDENTIAL_REJECTED"],
    ["rejected key", 401, { message: "Invalid API key" }, "CREDENTIAL_REJECTED"],
    ["missing bucket", 400, { statusCode: "404", error: "Bucket not found", message: "Bucket not found" }, "BUCKET_NOT_FOUND"],
    ["permission", 400, { statusCode: "403", code: "AccessDenied" }, "PERMISSION_DENIED"],
    ["bad request", 400, { code: "InvalidRequest" }, "REQUEST_INVALID"],
    ["conflict", 400, { statusCode: "409", error: "Duplicate" }, "OBJECT_CONFLICT"],
    ["too large", 413, {}, "SIZE_REJECTED"],
    ["rate limit", 429, { code: "SlowDown" }, "RATE_LIMITED"],
    ["database timeout", 500, { code: "DatabaseTimeout" }, "STORAGE_TIMEOUT"],
    ["HTML gateway page", 502, "<html>bad gateway</html>", "GATEWAY_ERROR"],
    ["unknown", 418, { code: "SomethingNew", message: "?" }, "UNKNOWN_UPSTREAM_ERROR"],
  ])("%s", async (_name, status, body, expected) => {
    await expect(classifyStorageResponse(reply(status as number, body))).resolves.toMatchObject({ diagnosticCode: expected, upstreamStatus: status });
  });

  it("takes the code and request ID from gateway headers", async () => {
    await expect(classifyStorageResponse(reply(404, "", { "sb-error-code": "TenantNotFound", "sb-request-id": "0198-abcd-ef01" })))
      .resolves.toEqual({ diagnosticCode: "PROJECT_NOT_FOUND", upstreamStatus: 404, providerCode: "TenantNotFound", providerRequestId: "0198-abcd-ef01" });
  });

  it("drops codes and request IDs that are not allowlisted or look like credentials", async () => {
    const result = await classifyStorageResponse(reply(400, { code: SECRET }, { "sb-request-id": LEGACY }));
    expect(result).toEqual({ diagnosticCode: "REQUEST_INVALID", upstreamStatus: 400 });
  });

  it("reads only a bounded amount of the response", async () => {
    await expect(classifyStorageResponse(reply(503, "x".repeat(1_000_000)))).resolves.toMatchObject({ diagnosticCode: "GATEWAY_ERROR" });
  });

  it.each([
    [{ name: "TimeoutError" }, "TIMEOUT"], [{ name: "AbortError" }, "REQUEST_ABORTED"],
    [{ cause: { code: "ENOTFOUND" } }, "DNS_FAILURE"], [{ cause: { code: "ECONNREFUSED" } }, "CONNECTION_REFUSED"],
    [{ cause: { code: "ECONNRESET" } }, "CONNECTION_RESET"], [{ cause: { code: "CERT_HAS_EXPIRED" } }, "TLS_FAILURE"],
    [new TypeError("fetch failed"), "NETWORK_FAILURE"],
  ])("network error %#", (error, expected) => {
    expect(classifyStorageNetworkError(error)).toEqual({ diagnosticCode: expected });
  });

  it("names missing settings without values", () => {
    expect(missingStorageSettings({ SUPABASE_URL: "https://x.supabase.co" })).toEqual(["SUPABASE_PRODUCT_IMAGE_BUCKET", "SUPABASE_SECRET_KEY"]);
  });
});

describe("upload authorization diagnostics", () => {
  let logs: ReturnType<typeof vi.spyOn>;
  beforeEach(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await resetDatabase();
    vi.stubEnv("QLEAVES_STORAGE_MODE", "mock");
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SECRET_KEY", SECRET);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    vi.stubEnv("SUPABASE_PRODUCT_IMAGE_BUCKET", "product-images");
    logs = vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => { logs.mockRestore(); });
  afterAll(async () => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); await closePool(); });

  const post = async () => (await loggedInAgent()).post("/api/v1/admin/product-uploads").send(metadata);

  function expectNothingSensitive(response: request.Response) {
    const text = JSON.stringify(response.body) + JSON.stringify(logs.mock.calls);
    for (const secret of [SECRET, LEGACY, "sb_secret_", "signed_token_value", "raw upstream words", "products/staging", "token="]) {
      expect(text).not.toContain(secret);
    }
  }

  it("keeps the public error, adds safe details and logs them", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(400, { statusCode: "404", error: "Bucket not found", message: RAW }, { "sb-request-id": "req-abcdef12" })));
    const response = await post();
    expect(response.status).toBe(502);
    expect(response.body.error).toMatchObject({
      code: "IMAGE_UPLOAD_AUTHORIZATION_FAILED",
      message: "Product image upload could not be authorized",
      details: { upstreamStatus: 400, providerRequestId: "req-abcdef12" },
      requestId: expect.any(String),
    });
    const logged = JSON.parse(String(logs.mock.calls.at(-1)?.[0]));
    expect(logged).toMatchObject({ stage: "authorize", requestId: response.body.error.requestId, keyKind: "secret", sentAuthorizationHeader: false, purpose: "catalog", byteSize: 1000 });
    expectNothingSensitive(response);
  });

  it("sends a modern secret key only as apikey", async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply(200, { token: "t" }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await post()).status).toBe(201);
    const headers = fetchMock.mock.calls[0][1].headers as Record<string, string>;
    expect(headers.apikey).toBe(SECRET);
    expect(headers.Authorization).toBeUndefined();
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });

  it("sends a legacy service-role JWT as apikey and bearer token", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", LEGACY);
    const fetchMock = vi.fn().mockResolvedValue(reply(401, { message: RAW }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await post();
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ apikey: LEGACY, Authorization: `Bearer ${LEGACY}` });
    expect(response.body.error.details.diagnosticCode).toBe("CREDENTIAL_REJECTED");
    expectNothingSensitive(response);
  });

  it.each([
    ["missing token", () => Promise.resolve(reply(200, { url: "/no-token" })), "UPLOAD_TOKEN_MISSING"],
    ["malformed success body", () => Promise.resolve(reply(200, "not json")), "UPLOAD_TOKEN_MISSING"],
    ["null success body", () => Promise.resolve(reply(200, null)), "UPLOAD_TOKEN_MISSING"],
    ["DNS failure", () => Promise.reject(Object.assign(new TypeError(RAW), { cause: { code: "ENOTFOUND" } })), "DNS_FAILURE"],
    ["timeout", () => Promise.reject(new DOMException(RAW, "TimeoutError")), "TIMEOUT"],
  ])("%s", async (_name, result, expected) => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(result));
    const response = await post();
    expect(response.status).toBe(502);
    expect(response.body.error.details.diagnosticCode).toBe(expected);
    expectNothingSensitive(response);
  });

  it.each([
    ["SUPABASE_SECRET_KEY", "", "CONFIGURATION_MISSING"],
    ["SUPABASE_URL", "https://example.supabase.co/rest/v1", "CONFIGURATION_INVALID"],
  ])("configuration: %s", async (name, value, expected) => {
    vi.stubEnv(name, value);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await post();
    expect(response.status).toBe(500);
    expect(response.body.error).toMatchObject({ code: "INTERNAL_SERVER_ERROR", details: { diagnosticCode: expected } });
    expect(fetchMock).not.toHaveBeenCalled();
    expectNothingSensitive(response);
  });

  it("removes the first copied size and records nothing when the second copy fails", async () => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z2S8AAAAASUVORK5CYII=", "base64");
    let copies = 0;
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      if (!init?.method) return new Response(png, { headers: { "Content-Type": "image/png" } });
      if (init.method === "POST" && ++copies === 2) return reply(400, { statusCode: "413", code: "EntityTooLarge", message: RAW });
      return new Response(null, { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const staged = (purpose: string, id: string) => ({ stagingPath: `products/staging/${id}/${purpose}.png`, purpose, contentType: "image/png", byteSize: png.length, width: 1, height: 1 });
    const agent = await loggedInAgent();
    const response = await agent.post("/api/v1/admin/products").send({
      name: "Failed Fern", nameAr: "سرخس", slug: "failed-fern", sku: "QL-FF-1", description: "A fern used to test failed uploads.", descriptionAr: "سرخس لاختبار فشل الرفع.",
      category: "Indoor", categoryAr: "نباتات داخلية", light: "Low indirect", lightAr: "إضاءة منخفضة", priceQar: 10, imageAltText: "Fern",
      stagedImages: [staged("catalog", "550e8400-e29b-41d4-a716-446655440000"), staged("detail", "6ba7b810-9dad-41d1-80b4-00c04fd430c8")],
    });
    expect(response.status).toBe(502);
    expect(response.body.error).toMatchObject({ code: "IMAGE_UPLOAD_FAILED", details: { diagnosticCode: "SIZE_REJECTED" } });
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "DELETE")).toHaveLength(1);
    expect((await request(createApp()).get("/api/v1/products/failed-fern")).status).toBe(404);
    expectNothingSensitive(response);
  });
});
