import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/lib/prisma";
import { resetDatabase, seededProduct } from "../helpers";

describe("category PostgreSQL constraints", () => {
  beforeEach(async () => {
    await resetDatabase();
    await prisma.category.deleteMany({ where: { parentId: { not: null } } });
    await prisma.category.deleteMany();
  });
  afterAll(() => prisma.$disconnect());

  it("rejects duplicate, second and orphan assignments; preserves product/media on reassignment", async () => {
    const root = await prisma.category.create({ data: { name: "Indoor", slug: "indoor" } });
    const first = await prisma.category.create({ data: { name: "Office Plants", slug: "office-plants", parentId: root.id } });
    const second = await prisma.category.create({ data: { name: "Indoor Premium", slug: "indoor-premium", parentId: root.id } });
    const product = await seededProduct("house-plant");
    await prisma.productCategory.deleteMany({ where: { productId: product.id } });
    await prisma.productSpace.create({ data: { productId: product.id, space: "desk" } });
    const before = await prisma.product.findMany({ orderBy: { id: "asc" } });
    const mediaBefore = await prisma.productMedia.findMany({ orderBy: { id: "asc" } });
    const spacesBefore = await prisma.productSpace.findMany({ orderBy: [{ productId: "asc" }, { space: "asc" }] });
    const data = { productId: product.id, categoryId: first.id, ownerPriority: true, sortOrder: 12 };
    await prisma.productCategory.create({ data });
    await expect(prisma.productCategory.create({ data })).rejects.toMatchObject({ code: "P2002" });
    await expect(prisma.productCategory.create({ data: { ...data, categoryId: second.id } })).rejects.toMatchObject({ code: "P2002" });
    await expect(prisma.productCategory.create({ data: { ...data, productId: "missing" } })).rejects.toMatchObject({ code: "P2003" });
    await expect(prisma.category.delete({ where: { id: first.id } })).rejects.toMatchObject({ code: "P2003" });
    await expect(prisma.category.delete({ where: { id: root.id } })).rejects.toMatchObject({ code: "P2003" });
    await prisma.productCategory.update({ where: { productId: product.id }, data: { categoryId: second.id } });
    expect(await prisma.productCategory.count({ where: { productId: product.id } })).toBe(1);
    expect(await prisma.product.findMany({ orderBy: { id: "asc" } })).toEqual(before);
    expect(await prisma.productMedia.findMany({ orderBy: { id: "asc" } })).toEqual(mediaBefore);
    expect(await prisma.productSpace.findMany({ orderBy: [{ productId: "asc" }, { space: "asc" }] })).toEqual(spacesBefore);
    expect(await prisma.productCategory.findUniqueOrThrow({ where: { productId: product.id } })).toMatchObject({ categoryId: second.id, ownerPriority: true, sortOrder: 12 });
  });
});
