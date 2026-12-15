export function sqlState(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) ? code : undefined;
}

export function isTransactionConflict(error: unknown): boolean {
  const code = sqlState(error);
  return code === "40001" || code === "40P01";
}

/** Domain services must name the expected constraint, not handle all unique errors as one race. */
export function isConstraintViolation(error: unknown, code: "23505" | "23503", constraint: string): boolean {
  return sqlState(error) === code && (error as { constraint?: unknown }).constraint === constraint;
}

export function isMissingPgSchema(error: unknown): boolean {
  return ["42P01", "42703"].includes(sqlState(error) ?? "");
}

export function isPgUnavailable(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && (/^08[0-9A-Z]{3}$/.test(code) || ["57P01", "57P02", "57P03", "53300", "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "EHOSTUNREACH", "EPIPE", "EAI_AGAIN"].includes(code));
}
