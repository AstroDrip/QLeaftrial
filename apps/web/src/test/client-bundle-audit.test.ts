import { describe, expect, it } from "vitest";
import { auditClientBundle, type ClientChunk } from "../../build/client-bundle-audit";

const chunk = (fileName: string, imports: string[] = [], moduleIds: string[] = [], isEntry = false, code = "abc"): ClientChunk => ({ fileName, imports, moduleIds, isEntry, code });
const map = chunk("map.js", [], ["C:\\repo\\node_modules\\maplibre-gl\\dist\\maplibre-gl.js"]);

describe("client static startup graph", () => {
  it("keeps a deferred map out of the entry graph and counts bytes, not characters", () => {
    const result = auditClientBundle([chunk("entry.js", ["vendor.js"], [], true, "é"), chunk("vendor.js"), chunk("checkout.js", ["map.js"]), map]);
    expect(result.eagerFiles).toEqual(["entry.js", "vendor.js"]);
    expect(result.eagerBytes).toBe(5);
    expect(result.mapFiles).toEqual(["map.js"]);
    expect(result.eagerMap).toEqual([]);
  });
  it("detects a map pulled in through a shared dependency", () => {
    expect(auditClientBundle([chunk("entry.js", ["vendor.js"], [], true), chunk("vendor.js", ["map.js"]), map]).eagerMap).toEqual(["map.js"]);
  });
  it("handles cyclic imports without counting a shared chunk twice", () => {
    expect(auditClientBundle([chunk("entry.js", ["vendor.js", "vendor.js"], [], true), chunk("vendor.js", ["entry.js"]), map]).eagerBytes).toBe(6);
  });
  it("does not accept an empty entry or missing map graph as a successful audit", () => {
    expect(() => auditClientBundle([map])).toThrow("no entry");
    expect(() => auditClientBundle([chunk("entry.js", [], [], true)])).toThrow("map modules are missing");
  });
});
