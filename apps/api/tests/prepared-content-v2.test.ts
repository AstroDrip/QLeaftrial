import type { ProductRow } from "../src/lib/db-rows.js";
import { insertProductFixture, fixtureWriteRow, requireRow } from "./sql-fixtures.js";
import { describe, expect, it } from "vitest";
import { CONTENT_FIELDS } from "../src/lib/prepared-content";
import { classifyV2, prepareV2 } from "../src/lib/prepared-content-v2";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { updateAdminProductSchema } from "../src/modules/admin/admin-product.schemas";

const csv = (rows: Record<string, string>[]) => { const keys = Object.keys(rows[0]); return [keys.join(","), ...rows.map(r => keys.map(k => `"${r[k].replaceAll('"', '""')}"`).join(","))].join("\n"); };
function fixture() {
  const base = Object.fromEntries(CONTENT_FIELDS.map(key => [key, key === "description" ? "Original" : null]));
  const v1 = { ...base, description: "Version one", light: "V1 light" };
  const next = { ...v1, description: "Version two", light: "V2 light" };
  const rows = Array.from({ length: 193 }, (_, i) => ({ id: `id-${i}`, slug: `slug-${i}`, sku: `sku-${i}`, apply_status: i < 26 ? "HOLD_IDENTITY" : "READY_AFTER_APPROVAL", allowed_write_fields_json: JSON.stringify(CONTENT_FIELDS), new_fields_json: JSON.stringify(next), accepted_baselines_json: JSON.stringify([base, v1]) }));
  return { base, v1, next, rows, master: csv(rows), ready: csv(rows.slice(26)), deferred: csv(rows.slice(0, 26)) };
}
describe("V2 prepared content", () => {
  it("accepts the longer V2 watering instructions in the admin editor", () => {
    expect(updateAdminProductSchema.safeParse({ watering: "w".repeat(224) }).success).toBe(true);
    expect(updateAdminProductSchema.safeParse({ watering: "w".repeat(251) }).success).toBe(false);
  });
  it("enforces the complete source split and excludes holds", () => {
    const f = fixture(); const batch = prepareV2(f.master, f.ready, f.deferred);
    expect(batch.rows).toHaveLength(167); expect(batch.deferred).toHaveLength(26);
    expect(() => prepareV2(f.master, csv([f.rows[0], ...f.rows.slice(27)]), f.deferred)).toThrow();
  });
  it("matches one whole baseline, rejects mixed fields, and recognizes target without writing", () => {
    const f = fixture(), row = prepareV2(f.master, f.ready, f.deferred).rows[0];
    const identity = { id: row.id, slug: row.slug, sku: row.sku, updatedAt: new Date() };
    expect(classifyV2(row, { ...identity, ...f.base } as any).status).toBe("ready");
    expect(classifyV2(row, { ...identity, ...f.v1 } as any).status).toBe("ready");
    expect(classifyV2(row, { ...identity, ...f.base, light: "V1 light" } as any).status).toBe("conflict");
    expect(classifyV2(row, { ...identity, ...f.next } as any).status).toBe("already-applied");
  });
  it("guards a V2 apply after planning and preserves deferred products", async () => {
    const f = fixture(), dir = mkdtempSync(join(tmpdir(), "qleaves-v2-"));
    const master = join(dir, "master.csv"), ready = join(dir, "ready.csv"), deferred = join(dir, "deferred.csv"), plan = join(dir, "plan.json"), backup = join(dir, "backup.json");
    writeFileSync(master, f.master); writeFileSync(ready, f.ready); writeFileSync(deferred, f.deferred);
    for (const index of [0, 26, 27, 28]) {
      const row = f.rows[index];
      await insertProductFixture({ id: row.id, slug: row.slug, sku: row.sku, name: "Fixture", category: "fixture", priceQar: 20, costPrice: 0, ...(index === 28 ? f.v1 : f.base), ...(index === 27 ? { light: "V1 light" } : {}) } as any);
    }
    const run = (...args: string[]) => JSON.parse(execFileSync(process.execPath, ["--import", "tsx", "scripts/prepared-content-v2.ts", "--postgresql", "--approved-production-content-write", "--approved-final-content-write", `--master=${master}`, `--ready=${ready}`, `--deferred=${deferred}`, `--plan=${plan}`, ...args], { encoding: "utf8", env: { ...process.env } }));
    const preview = run(); expect(preview.ready).toBe(2); expect(preview.conflicts.find((x: any) => x.id === "id-27")).toBeTruthy(); expect(preview.deferred).toHaveLength(26);
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"light\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",["client change",new Date(),"id-26"]);
    const applied = run("--apply", `--backup=${backup}`); expect(applied.updated).toEqual(["id-28"]); expect(applied.conflicts).toEqual(["id-26"]);
    expect((await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",["id-0"])).description).toBe("Original");
    expect((await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",["id-28"])).description).toBe("Version two");
    const rollback = JSON.parse(execFileSync(process.execPath, ["--import", "tsx", "scripts/prepared-content-update.ts", "--postgresql", "--approved-production-content-write", "--approved-final-content-write", `--rollback=${backup}`, "--apply"], { encoding: "utf8", env: { ...process.env } }));
    expect(rollback.restored).toEqual(["id-28"]);
    expect((await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",["id-28"])).description).toBe("Version one");
  }, 60000);
});
