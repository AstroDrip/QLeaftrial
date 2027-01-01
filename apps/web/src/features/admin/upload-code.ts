import { ApiClientError } from "../../lib/api-error";

/** Admin screens only: adds the server's short upload diagnostic to the friendly message. */
export function withUploadCode(message: string, error: unknown): string {
  if (!(error instanceof ApiClientError)) return message;
  const code = error.details?.diagnosticCode;
  if (typeof code !== "string" || !/^[A-Z_]{1,60}$/.test(code)) return message;
  return `${message} [${code}${error.requestId ? ` · ${error.requestId}` : ""}]`;
}
