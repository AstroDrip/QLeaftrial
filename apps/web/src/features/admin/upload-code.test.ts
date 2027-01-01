import { describe, expect, it } from "vitest";
import { ApiClientError } from "../../lib/api-error";
import { friendlyError } from "../../lib/friendly-error";
import { withUploadCode } from "./upload-code";

describe("admin upload code", () => {
  it("adds the diagnostic code and reference without server wording", () => {
    const error = new ApiClientError("raw server wording", "IMAGE_UPLOAD_AUTHORIZATION_FAILED", "req-123", 502, { diagnosticCode: "BUCKET_NOT_FOUND" });
    expect(withUploadCode(friendlyError(error, "en"), error)).toBe("The shop is briefly unavailable. Please try again in a moment. [BUCKET_NOT_FOUND · req-123]");
  });

  it("leaves other errors, and anything that is not a plain code, unchanged", () => {
    expect(withUploadCode("Message", new Error("x"))).toBe("Message");
    expect(withUploadCode("Message", new ApiClientError("x", "Y", undefined, 502, { diagnosticCode: "sb_secret_abc" }))).toBe("Message");
  });
});
