import { createHmac } from "node:crypto";
import { getPool } from "./pg-pool.js";
import { consumeBucket, deleteBuckets, findBucket } from "./pg-rate-limit-repository.js";

export type RateLimitDecision = { limited: boolean; retryAfterSeconds: number };

type RateLimitInput = {
  limiter: string;
  clientKey: string;
  limit: number;
  windowMs: number;
  now?: number;
};

const TEST_SALT = "qleaves-test-rate-limit-salt-32-bytes";
const MINIMUM_PRODUCTION_SALT_LENGTH = 32;

function salt(): string {
  const value = process.env.RATE_LIMIT_SALT?.trim();
  if (process.env.NODE_ENV === "production") {
    if (!value || value.length < MINIMUM_PRODUCTION_SALT_LENGTH) {
      throw new Error(
        `RATE_LIMIT_SALT must contain at least ${MINIMUM_PRODUCTION_SALT_LENGTH} characters in production`,
      );
    }
    return value;
  }
  if (value) return value;
  return TEST_SALT;
}

// Shared server secret for signing values such as invoice links.
export function linkSigningKey(): string {
  return salt();
}

function hashKey(limiter: string, clientKey: string): string {
  return createHmac("sha256", salt())
    .update(`${limiter}\0${clientKey.trim().toLowerCase()}`)
    .digest("hex");
}

function validateInput(input: RateLimitInput): void {
  if (input.now !== undefined && (!Number.isSafeInteger(input.now) || !Number.isFinite(new Date(input.now).getTime()))) throw new Error("Invalid rate-limit clock");
  if (!input.limiter.trim() || !input.clientKey.trim()) {
    throw new Error("Rate-limit names and client keys must not be empty");
  }
  if (!Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 2147483647) {
    throw new Error("Rate-limit limits must be positive integers");
  }
  if (!Number.isSafeInteger(input.windowMs) || input.windowMs < 1 || !Number.isFinite(new Date((input.now ?? Date.now()) + input.windowMs).getTime())) {
    throw new Error("Rate-limit windows must be positive integers");
  }
}

export async function consumeRateLimit(input: RateLimitInput): Promise<RateLimitDecision> {
  validateInput(input);
  const now = new Date(input.now ?? Date.now());
  const expiresAt = new Date(now.getTime() + input.windowMs);
  const keyHash = hashKey(input.limiter, input.clientKey);
  const decision = await consumeBucket(getPool(), input.limiter, keyHash, input.limit, now, expiresAt);
  return { limited: decision.limited, retryAfterSeconds: Math.max(1, Math.ceil((decision.expiresAt.getTime() - now.getTime()) / 1000)) };
}

export async function inspectRateLimit(input: RateLimitInput): Promise<RateLimitDecision> {
  validateInput(input);
  const now = new Date(input.now ?? Date.now());
  const existing = await findBucket(getPool(), input.limiter, hashKey(input.limiter, input.clientKey));
  if (!existing || existing.expiresAt <= now || existing.attempts < input.limit) return { limited: false, retryAfterSeconds: 0 };
  return { limited: true, retryAfterSeconds: Math.max(1, Math.ceil((existing.expiresAt.getTime() - now.getTime()) / 1000)) };
}

export async function clearRateLimit(limiter: string, clientKey?: string): Promise<void> {
  await deleteBuckets(getPool(), limiter, clientKey ? hashKey(limiter, clientKey) : undefined);
}
