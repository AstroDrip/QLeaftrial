import { describe, expect, it } from "vitest";
import { acceptsLocalPreviewRequest, localPreviewEnvironment, PREVIEW_ORIGIN, PREVIEW_PORT } from "../scripts/local-preview-config.js";

const url = `postgresql://postgres:${"a".repeat(48)}@127.0.0.1:54349/qleaves_restore`;
describe("private local preview isolation", () => {
  it("pins both database URLs and disables all current external integration credentials", () => {
    const env = localPreviewEnvironment(url, "local-salt");
    expect(env.DATABASE_URL).toBe(url);
    expect(env.DIRECT_URL).toBe(url);
    expect(env.NODE_ENV).toBe("development");
    expect(env.PUBLIC_SITE_URL).toBe(PREVIEW_ORIGIN);
    for (const key of ["SUPABASE_URL", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "EMAIL_PROVIDER_API_KEY", "ORDER_NOTIFICATION_EMAIL", "GOOGLE_SHEETS_ID", "GOOGLE_PRIVATE_KEY", "CRON_SECRET", "FAWRAN_RECIPIENT_IDENTIFIER"]) expect(env[key]).toBe("");
  });
  it.each([url.replace("127.0.0.1", "production.example.test"), url.replace("54349", "5432"), url.replace("qleaves_restore", "postgres"), `${url}?host=production.example.test`])("refuses non-copy URLs: %s", bad => {
    expect(() => localPreviewEnvironment(bad, "local-salt")).toThrow("Verified local-copy");
  });
  it("rejects foreign host and browser origin", () => {
    const host = `127.0.0.1:${PREVIEW_PORT}`;
    expect(acceptsLocalPreviewRequest(host, undefined)).toBe(true);
    expect(acceptsLocalPreviewRequest(host, PREVIEW_ORIGIN)).toBe(true);
    expect(acceptsLocalPreviewRequest("example.test", PREVIEW_ORIGIN)).toBe(false);
    expect(acceptsLocalPreviewRequest(host, "https://qleaves.qa")).toBe(false);
    expect(acceptsLocalPreviewRequest(host, "null")).toBe(false);
  });
});
