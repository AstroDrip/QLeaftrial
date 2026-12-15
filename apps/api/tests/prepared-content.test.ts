import type { ProductRow } from "../src/lib/db-rows.js";
import { insertProductFixture, requireRow, fixtureWriteRow } from "./sql-fixtures.js";
import { describe, expect, it } from "vitest";
import { CONTENT_FIELDS, compareRow, parseCsv, prepareRows } from "../src/lib/prepared-content";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const csv = (rows: Record<string, string>[]) => {
  const keys = Object.keys(rows[0]);
  return [keys.join(","), ...rows.map(row => keys.map(key => `"${row[key].replaceAll('"', '""')}"`).join(","))].join("\r\n");
};
function fixtures() {
  const old = Object.fromEntries(CONTENT_FIELDS.map(key => [key, key === "description" ? "Original" : null]));
  const next = { ...old, description: "Exact, prepared\nwording", descriptionAr: "نص عربي" };
  const rows = Array.from({ length: 193 }, (_, index) => ({ id: `id-${index}`, slug: `slug-${index}`, sku: `sku-${index}`, snapshotUpdatedAt: "2026-12-11 11:03:29.19", apply_status: index < 26 ? "HOLD_IDENTITY" : "READY_AFTER_APPROVAL", old_fields_json: JSON.stringify(old), new_fields_json: JSON.stringify(next) }));
  return { master: csv(rows), ready: csv(rows.slice(26)), rows, old, next };
}
describe("prepared catalogue content", () => {
  it("preserves CSV text and validates the complete master and eligible subset", () => {
    const input = fixtures(); const result = prepareRows(input.master, input.ready);
    expect(result.ready).toHaveLength(167); expect(result.held).toHaveLength(26);
    expect(result.ready[0].next.description).toBe("Exact, prepared\nwording");
    expect(parseCsv(input.ready)[0].id).toBe("id-26");
    expect(() => prepareRows(input.master, csv([input.rows[0], ...input.rows.slice(27)]))).toThrow(/Ineligible/);
    const changed = input.rows.slice(26).map(row => ({ ...row })); changed[0].new_fields_json = changed[0].new_fields_json.replace("prepared", "changed");
    expect(() => prepareRows(input.master, csv(changed))).toThrow(/Master mismatch/);
  });
  it("skips timestamps and field conflicts and recognizes already-applied content", () => {
    const input = fixtures(); const row = prepareRows(input.master, input.ready).ready[0];
    const current = { id: row.id, slug: row.slug, sku: row.sku, updatedAt: row.updatedAt, ...row.old };
    expect(compareRow(row, current).status).toBe("ready");
    expect(compareRow(row, { ...current, updatedAt: new Date(row.updatedAt.getTime() + 1) }).reasons).toContain("updatedAt differs");
    expect(compareRow(row, { ...current, light: "client change" }).reasons).toContain("light differs");
    expect(compareRow(row, { ...current, ...row.next, updatedAt: new Date() }).status).toBe("already-applied");
  });
  it("dry-runs, applies only matching records, reruns safely, and rolls back without touching holds", async () => {
    const input = fixtures(); const prepared = prepareRows(input.master, input.ready);
    const dir = mkdtempSync(join(tmpdir(), "qleaves-content-test-"));
    const master = join(dir, "master.csv"); const ready = join(dir, "ready.csv"); const backup = join(dir, "backup.json");
    writeFileSync(master, input.master); writeFileSync(ready, input.ready);
    for (const index of [0, 1]) {
      const row = prepared.ready[index];
      await insertProductFixture({ id: row.id, slug: row.slug, sku: row.sku, name: "Fixture", category: "fixture", priceQar: 20, costPrice: 0, updatedAt: row.updatedAt, ...row.old, ...(index === 1 ? { light: "new client value" } : {}) });
    }
    const held = input.rows[0];
    await insertProductFixture({ id: held.id, slug: held.slug, sku: held.sku, name: "Held fixture", category: "fixture", priceQar: 20, costPrice: 0, description: "Original" });
    const run = (...args: string[]) => JSON.parse(execFileSync(process.execPath, ["--import", "tsx", "scripts/prepared-content-update.ts", "--postgresql", "--approved-production-content-write", "--approved-final-content-write", ...args], { encoding: "utf8", env: { ...process.env } }));
    const args = [`--master=${master}`, `--ready=${ready}`];
    const preview = run(...args);
    expect(preview.ready).toEqual([prepared.ready[0].id]);
    expect(preview.conflicts.find((entry: { id: string }) => entry.id === prepared.ready[1].id).reasons).toContain("light differs");
    const applied = run(...args, "--apply", `--backup=${backup}`);
    expect(applied.updated).toEqual([prepared.ready[0].id]);
    expect(JSON.parse(readFileSync(backup, "utf8")).rows).toHaveLength(1);
    expect(run(...args).alreadyApplied).toContain(prepared.ready[0].id);
    expect((await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[held.id])).description).toBe("Original");
    expect((await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[prepared.ready[1].id])).light).toBe("new client value");
    expect(run(`--rollback=${backup}`, "--apply").restored).toEqual([prepared.ready[0].id]);
    const restored = await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[prepared.ready[0].id]);
    expect(restored.description).toBe("Original"); expect(restored.priceQar).toBe(20);
    const previous = join(dir, "previous.json"); const plan = join(dir, "plan.json"); const newBackup = join(dir, "new-backup.json");
    writeFileSync(previous, JSON.stringify({ format: "qleaves-prepared-content-backup-v1", rows: prepared.ready.map(row => ({ id: row.id, slug: row.slug, sku: row.sku, old: row.old, next: row.next, updatedAt: "2026-12-12T00:00:00.000Z" })) }));
    const rerun = (...more: string[]) => JSON.parse(execFileSync(process.execPath, ["--import", "tsx", "scripts/prepared-content-reapply.ts", "--postgresql", "--approved-production-content-write", "--approved-final-content-write", ...args, `--previous-backup=${previous}`, ...more], { encoding: "utf8", env: { ...process.env } }));
    const review = rerun(`--plan=${plan}`);
    expect(review.ready).toBe(1); expect(review.deferred).toBe(26);
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"light\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",["changed after review",new Date(),prepared.ready[0].id]);
    const stale = rerun(`--plan=${plan}`, "--apply", `--backup=${newBackup}`);
    expect(stale.updated).toEqual([]); expect(stale.conflicts).toEqual([prepared.ready[0].id]);
    expect((await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[prepared.ready[0].id])).light).toBe("changed after review");
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"light\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[null,new Date(),prepared.ready[0].id]);
    const plan2 = join(dir, "plan2.json"), backup2 = join(dir, "backup2.json");
    expect(rerun(`--plan=${plan2}`).ready).toBe(1);
    expect(rerun(`--plan=${plan2}`, "--apply", `--backup=${backup2}`).updated).toEqual([prepared.ready[0].id]);
    expect((await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[held.id])).description).toBe("Original");
  }, 60000);
});
