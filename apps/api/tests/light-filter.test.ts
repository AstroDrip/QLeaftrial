import { describe, expect, it } from "vitest";
import { lightKey, lightOptions, matchesLight } from "../src/lib/light-filter";

describe("concise catalogue light filters", () => {
  it("groups long descriptions without interpreting warning clauses as recommendations", () => {
    expect(lightKey("Bright indirect light; avoid harsh direct sun")).toBe("Bright indirect");
    expect(lightKey("Bright gentle light with a little morning sun")).toBe("Gentle light");
    expect(lightKey("Very bright light with several hours of direct sun; provide shelter")).toBe("Direct sun");
    expect(lightKey("Low to medium indirect light")).toBe("Low to bright indirect");
    expect(lightKey("Partial shade; avoid midday sun")).toBe("Partial shade");
    expect(lightKey("Unknown special growing conditions")).toBe("Other light needs");
    expect(matchesLight("Bright indirect light; avoid harsh direct sun", "Direct sun")).toBe(false);
    expect(matchesLight("Unknown special growing conditions", "Other light needs")).toBe(true);
    expect(matchesLight("Unknown special growing conditions", "Different unknown conditions")).toBe(false);
  });
  it("returns one translated label per group without changing original text", () => {
    const products = [{ light: "Bright indirect; avoid sun" }, { light: "Bright indirect; keep away from hot glass" }, { light: null }];
    expect(lightOptions(products)).toEqual({ lights: ["Bright indirect"], lightLabels: { "Bright indirect": "إضاءة ساطعة غير مباشرة" } });
    expect(products[0].light).toBe("Bright indirect; avoid sun");
  });
});
