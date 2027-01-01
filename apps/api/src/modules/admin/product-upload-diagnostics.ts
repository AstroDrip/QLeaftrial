// Safe diagnostics for product-photo Storage calls. Nothing here may record a key, token, signed URL,
// object path, photograph or upstream message: only allowlisted codes, statuses, IDs and image facts.

const MAX_ERROR_BYTES = 4_096;

const PROVIDER_CODES = new Map<string, string>(Object.entries({
  InvalidJWT: "CREDENTIAL_REJECTED",
  UNAUTHORIZED: "CREDENTIAL_REJECTED",
  UNAUTHORIZED_MISSING_API_KEY: "CREDENTIAL_REJECTED",
  AccessDenied: "PERMISSION_DENIED",
  InvalidSignature: "CREDENTIAL_REJECTED",
  NoSuchBucket: "BUCKET_NOT_FOUND",
  TenantNotFound: "PROJECT_NOT_FOUND",
  InvalidBucketName: "BUCKET_NAME_INVALID",
  InvalidKey: "REQUEST_INVALID",
  InvalidMimeType: "MIME_TYPE_REJECTED",
  InvalidRequest: "REQUEST_INVALID",
  ResourceAlreadyExists: "OBJECT_CONFLICT",
  KeyAlreadyExists: "OBJECT_CONFLICT",
  Duplicate: "OBJECT_CONFLICT",
  EntityTooLarge: "SIZE_REJECTED",
  SlowDown: "RATE_LIMITED",
  DatabaseTimeout: "STORAGE_TIMEOUT",
  DatabaseError: "STORAGE_INTERNAL",
  InternalError: "STORAGE_INTERNAL",
}));

// Messages are only matched here, never stored. Older Storage responses often carry no usable code.
const MESSAGE_PATTERNS: Array<[RegExp, string]> = [
  [/required property 'authorization'/i, "AUTHORIZATION_HEADER_MISSING"],
  [/invalid compact jws/i, "CREDENTIAL_NOT_A_JWT"],
  [/signature verification failed|invalid api key|no api key/i, "CREDENTIAL_REJECTED"],
  [/bucket not found/i, "BUCKET_NOT_FOUND"],
  [/row-level security/i, "PERMISSION_DENIED"],
];

const STATUS_CODES: Record<number, string> = {
  400: "REQUEST_INVALID", 401: "CREDENTIAL_REJECTED", 403: "PERMISSION_DENIED", 404: "NOT_FOUND",
  408: "TIMEOUT", 409: "OBJECT_CONFLICT", 413: "SIZE_REJECTED", 429: "RATE_LIMITED",
  502: "GATEWAY_ERROR", 503: "GATEWAY_ERROR", 504: "TIMEOUT",
};

export type StorageFailure = {
  diagnosticCode: string;
  upstreamStatus?: number;
  providerCode?: string;
  providerRequestId?: string;
};

const SAFE_ID = /^[A-Za-z0-9-]{8,64}$/;

async function boundedText(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < MAX_ERROR_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value.subarray(0, MAX_ERROR_BYTES - total));
      total += value.byteLength;
    }
    await reader.cancel();
  } catch {
    // A broken error body must not hide the status we already have.
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function classifyStorageResponse(response: Response): Promise<StorageFailure> {
  let body: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(await boundedText(response));
    if (parsed && typeof parsed === "object") body = parsed as Record<string, unknown>;
  } catch {
    // Not JSON (for example a gateway's HTML page).
  }
  const providerCode = [response.headers.get("sb-error-code"), body.code, body.error]
    .find((value): value is string => typeof value === "string" && PROVIDER_CODES.has(value));
  const message = typeof body.message === "string" ? body.message : "";
  // Storage often answers HTTP 400 and puts the real status (403, 404, 409) in the body.
  const bodyStatus = Number(body.statusCode);
  const status = Number.isInteger(bodyStatus) && bodyStatus >= 400 && bodyStatus < 600 ? bodyStatus : response.status;
  const requestId = response.headers.get("sb-request-id") ?? "";
  return {
    diagnosticCode: MESSAGE_PATTERNS.find(([pattern]) => pattern.test(message))?.[1]
      ?? (providerCode ? PROVIDER_CODES.get(providerCode) : undefined)
      ?? STATUS_CODES[status]
      ?? "UNKNOWN_UPSTREAM_ERROR",
    upstreamStatus: response.status,
    ...(providerCode ? { providerCode } : {}),
    ...(SAFE_ID.test(requestId) ? { providerRequestId: requestId } : {}),
  };
}

export function classifyStorageNetworkError(error: unknown): StorageFailure {
  const { name, cause } = (error ?? {}) as { name?: unknown; cause?: { code?: unknown } };
  const code = typeof cause?.code === "string" ? cause.code : "";
  const diagnosticCode = name === "TimeoutError" || /TIMEOUT|ETIMEDOUT/.test(code) ? "TIMEOUT"
    : name === "AbortError" ? "REQUEST_ABORTED"
    : code === "ENOTFOUND" || code === "EAI_AGAIN" ? "DNS_FAILURE"
    : code === "ECONNREFUSED" ? "CONNECTION_REFUSED"
    : code === "ECONNRESET" || code === "UND_ERR_SOCKET" ? "CONNECTION_RESET"
    : /CERT|TLS|SSL/.test(code) ? "TLS_FAILURE"
    : "NETWORK_FAILURE";
  return { diagnosticCode };
}

/** Names only, never values. */
export function missingStorageSettings(env: NodeJS.ProcessEnv = process.env): string[] {
  const missing = ["SUPABASE_URL", "SUPABASE_PRODUCT_IMAGE_BUCKET"].filter((name) => !env[name]?.trim());
  if (!env.SUPABASE_SECRET_KEY?.trim() && !env.SUPABASE_SERVICE_ROLE_KEY?.trim()) missing.push("SUPABASE_SECRET_KEY");
  return missing;
}

/** The format of a key, which decides the headers sent. Never any part of the key. */
export function storageKeyKind(apiKey: string): "secret" | "publishable" | "jwt" | "unrecognized" {
  if (apiKey.startsWith("sb_secret_")) return "secret";
  if (apiKey.startsWith("sb_publishable_")) return "publishable";
  if (apiKey.startsWith("eyJ")) return "jwt";
  return "unrecognized";
}

export function logStorageFailure(stage: "authorize" | "read-staged" | "finalize", failure: StorageFailure, context: Record<string, unknown>): void {
  console.error(JSON.stringify({ level: "error", event: "product-image-storage-failed", stage, ...failure, ...context }));
}
