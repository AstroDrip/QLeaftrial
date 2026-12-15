import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import { CONTENT_FIELDS } from "../src/lib/prepared-content";
import { TEST_DATABASE_FILE } from "./test-database-path";

describe("final content transaction", () => {
  it("applies only unchanged records, keeps media and ordering safe, and can roll back", async () => {
    const category = await prisma.category.create({ data: { slug: "indoor-premium", name: "Indoor Premium", sortOrder: 1 } });
    const create = (id: string, slug: string, name: string, sortOrder: number) => prisma.product.create({ data: { id, slug, sku: id, name, description: "Original description", category: "Indoor", priceQar: 100, costPrice: 10, categories: { create: { categoryId: category.id, sortOrder, ownerPriority: true } } } });
    await create("standard", "dieffenbachia", "Dieffenbachia", 3);
    await create("maroba", "diffenbachia-maroba", "Diffenbachia Maroba", 100);
    await create("congo", "philodendron-green-congo", "Philodendron Green Congo", 10);
    await create("red", "aglaonema-red", "Aglonima red", 20);
    const media = await prisma.productMedia.create({ data: { productId: "congo", url: "/original.webp", altText: "Philodendron 'Imperial Green'", sortOrder: 0 } });
    const all = await prisma.product.findMany({ where: { id: { in: ["maroba", "congo", "red"] } }, include: { categories: { select: { category: { select: { slug: true } }, sortOrder: true, ownerPriority: true, reviewRequired: true, reviewNote: true } } } });
    const entry = (id: string, changes: object, extra: object = {}) => {
      const p = all.find(p => p.id === id)!;
      return { id: p.id, slug: p.slug, sku: p.sku, expected: { updatedAt: p.updatedAt, name: p.name, scientificName: p.scientificName, searchAliases: p.searchAliases, reviewNote: p.reviewNote, needsReview: p.needsReview, ...Object.fromEntries(CONTENT_FIELDS.map(k => [k, p[k]])) }, changes, category: null, media: [], ...extra };
    };
    const maroba = all.find(p => p.id === "maroba")!;
    const plan = { format: "qleaves-final-content-proposal-v1", issues: [], entries: [entry("maroba", { name: "Dieffenbachia Maroba" }, { category: { expected: maroba.categories[0], changes: { sortOrder: 2 } } }), entry("congo", { scientificName: "Philodendron 'Congo'" }, { media: [{ id: media.id, updatedAt: media.updatedAt, old: media.altText, next: "Philodendron 'Congo'" }] }), entry("red", { name: "Aglaonema Red" })] };
    const dir = mkdtempSync(join(tmpdir(), "qleaves-final-test-")), planPath = join(dir, "plan.json"), backup = join(dir, "backup.json");
    writeFileSync(planPath, JSON.stringify(plan));
    const run = (...args: string[]) => JSON.parse(execFileSync(process.execPath, ["--import", "tsx", "scripts/apply-final-content-batch.ts", `--sqlite=${TEST_DATABASE_FILE}`, `--plan=${planPath}`, ...args], { encoding: "utf8", env: { ...process.env, DATABASE_URL: "", DIRECT_URL: "" } }));
    expect(run().ready).toHaveLength(3);
    await prisma.product.update({ where: { id: "red" }, data: { priceQar: 120 } });
    const applied = run("--apply", `--backup=${backup}`);
    expect(applied.updated.sort()).toEqual(["congo", "maroba"]); expect(applied.conflicts[0].id).toBe("red");
    expect((await prisma.productCategory.findUniqueOrThrow({ where: { productId: "maroba" } })).sortOrder).toBe(2);
    expect((await prisma.productMedia.findUniqueOrThrow({ where: { id: media.id } })).altText).toBe("Philodendron 'Congo'");
    expect((await prisma.product.findUniqueOrThrow({ where: { id: "red" } })).priceQar).toBe(120);
    expect(run().alreadyApplied.map((entry: { id: string }) => entry.id).sort()).toEqual(["congo", "maroba"]);
    const restored = run("--apply", `--rollback=${backup}`); expect(restored.restored.sort()).toEqual(["congo", "maroba"]);
    expect((await prisma.productCategory.findUniqueOrThrow({ where: { productId: "maroba" } })).sortOrder).toBe(100);
    const original = await prisma.productMedia.findUniqueOrThrow({ where: { id: media.id } }); expect(original.altText).toBe(media.altText); expect(original.url).toBe("/original.webp");
  }, 60000);
});
