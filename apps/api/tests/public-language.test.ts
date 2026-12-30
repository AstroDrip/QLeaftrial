import { describe, expect, it } from "vitest";
import { isLocalizedPath, localizedPath } from "../src/lib/public-language.js";

describe("localized public paths", () => {
  it("uses /ar as the canonical Arabic homepage path", () => {
    expect(isLocalizedPath("/ar")).toBe(true);
    expect(isLocalizedPath("/ar/")).toBe(true);
    expect(localizedPath("/", "ar")).toBe("/ar");
    expect(localizedPath("/ar", "ar")).toBe("/ar");
    expect(localizedPath("/ar", "en")).toBe("/");
  });

  it("normalizes the old Arabic homepage query without dropping unrelated query or fragment state", () => {
    expect(localizedPath("/?lang=ar", "ar")).toBe("/ar");
    expect(localizedPath("/?campaign=spring&lang=ar#plants", "ar")).toBe("/ar?campaign=spring#plants");
    expect(localizedPath("/ar?campaign=spring&lang=ar#plants", "en")).toBe("/?campaign=spring#plants");
  });

  it("keeps the existing query-based localization for other public routes", () => {
    expect(localizedPath("/shop?category=indoor", "ar")).toBe("/shop?category=indoor&lang=ar");
    expect(localizedPath("/shop?category=indoor&lang=ar", "ar")).toBe("/shop?category=indoor&lang=ar");
    expect(localizedPath("/shop?category=indoor&lang=ar", "en")).toBe("/shop?category=indoor");
  });
});
