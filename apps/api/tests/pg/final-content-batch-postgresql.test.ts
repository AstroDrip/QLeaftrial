import { rows } from "../../src/lib/db-query.js";
import type { CategoryRow, ProductRow, ProductCategoryRow, ProductMediaRow } from "../../src/lib/db-rows.js";
import { fixtureWrite, requireRow, insertProductFixture, insertFixture, attachAll, withCategories, fixtureWriteRow } from "../sql-fixtures.js";
import { closePool, getPool } from "../../src/lib/pg-pool.js";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { ensureCategories } from "../../src/lib/category-reconciliation";
import { CONTENT_FIELDS } from "../../src/lib/prepared-content";
import { resetDatabase } from "../helpers";

describe("final content transaction on PostgreSQL", () => {
  afterAll(async () => {
    try {
      await fixtureWrite("DELETE FROM public.\"Product\" WHERE \"id\"=ANY($1::text[])",[["standard", "maroba", "congo", "red"]]);
    } finally { await closePool(); }
  });
  it("applies only unchanged records, keeps media and ordering safe, and can roll back", async () => {
    await resetDatabase();
    // The PostgreSQL suite shares a disposable database. Seed the canonical parent/child tree,
    // not a standalone category that later tests would reject.
    const categories = await ensureCategories(getPool());
    const categoryId = categories.get("indoor-premium");
    if (!categoryId) throw new Error("Missing canonical indoor-premium fixture");
    expect(await requireRow<{parent:{slug:string}}>("SELECT json_build_object('slug',(SELECT p.slug FROM public.\"Category\" p WHERE p.id=c.\"parentId\")) AS parent FROM public.\"Category\" c WHERE \"id\" IS NOT DISTINCT FROM $1",[categoryId])).toEqual({ parent: { slug: "indoor" } });
    const create = (id: string, slug: string, name: string, sortOrder: number) => insertProductFixture({ id, slug, sku: id, name, description: "Original description", category: "Indoor", priceQar: 100, costPrice: 10, categories: { create: { categoryId, sortOrder, ownerPriority: true } } });
    await create("standard", "dieffenbachia", "Dieffenbachia", 3);
    await create("maroba", "diffenbachia-maroba", "Diffenbachia Maroba", 100);
    await create("congo", "philodendron-green-congo", "Philodendron Green Congo", 10);
    await create("red", "aglaonema-red", "Aglonima red", 20);
    const media = await insertFixture("ProductMedia",{ productId: "congo", url: "/original.webp", altText: "Philodendron 'Imperial Green'", sortOrder: 0 });
    const all = await attachAll(rows<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\"=ANY($1::text[])",[["maroba", "congo", "red"]]),withCategories);
    const entry = (id: string, changes: object, extra: object = {}) => {
      const p = all.find(p => p.id === id)!;
      return { id: p.id, slug: p.slug, sku: p.sku, expected: { updatedAt: p.updatedAt, name: p.name, scientificName: p.scientificName, searchAliases: p.searchAliases, reviewNote: p.reviewNote, needsReview: p.needsReview, ...Object.fromEntries(CONTENT_FIELDS.map(k => [k, p[k]])) }, changes, category: null, media: [], ...extra };
    };
    const maroba = all.find(p => p.id === "maroba")!;
    const plan = { format: "qleaves-final-content-proposal-v1", issues: [], entries: [entry("maroba", { name: "Dieffenbachia Maroba" }, { category: { expected: maroba.categories[0], changes: { sortOrder: 2 } } }), entry("congo", { scientificName: "Philodendron 'Congo'" }, { media: [{ id: media.id, updatedAt: media.updatedAt, old: media.altText, next: "Philodendron 'Congo'" }] }), entry("red", { name: "Aglaonema Red" })] };
    const dir = mkdtempSync(join(tmpdir(), "qleaves-final-test-")), planPath = join(dir, "plan.json"), backup = join(dir, "backup.json");
    writeFileSync(planPath, JSON.stringify(plan));
    const run = (...args: string[]) => JSON.parse(execFileSync(process.execPath, ["--import", "tsx", "scripts/apply-final-content-batch.ts", "--postgresql", "--approved-final-content-write", `--plan=${planPath}`, ...args], { encoding: "utf8", env: { ...process.env } }));
    expect(run().ready).toHaveLength(3);
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"priceQar\"=$1,\"updatedAt\"=$2 WHERE \"id\" IS NOT DISTINCT FROM $3 RETURNING *",[120,new Date(),"red"]);
    const applied = run("--apply", `--backup=${backup}`);
    expect(applied.updated.sort()).toEqual(["congo", "maroba"]); expect(applied.conflicts[0].id).toBe("red");
    expect((await requireRow<ProductCategoryRow>("SELECT * FROM public.\"ProductCategory\" WHERE \"productId\" IS NOT DISTINCT FROM $1 LIMIT 1",["maroba"])).sortOrder).toBe(2);
    expect((await requireRow<ProductMediaRow>("SELECT * FROM public.\"ProductMedia\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[media.id])).altText).toBe("Philodendron 'Congo'");
    expect((await requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",["red"])).priceQar).toBe(120);
    expect(run().alreadyApplied.map((entry: { id: string }) => entry.id).sort()).toEqual(["congo", "maroba"]);
    const restored = run("--apply", `--rollback=${backup}`); expect(restored.restored.sort()).toEqual(["congo", "maroba"]);
    expect((await requireRow<ProductCategoryRow>("SELECT * FROM public.\"ProductCategory\" WHERE \"productId\" IS NOT DISTINCT FROM $1 LIMIT 1",["maroba"])).sortOrder).toBe(100);
    const original = await requireRow<ProductMediaRow>("SELECT * FROM public.\"ProductMedia\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[media.id]); expect(original.altText).toBe(media.altText); expect(original.url).toBe("/original.webp");
  }, 60000);
});
