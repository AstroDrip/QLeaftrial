import { rows } from "../../src/lib/db-query.js";
import type { ProductRow, ProductMediaRow, ProductSpaceRow, ProductCategoryRow } from "../../src/lib/db-rows.js";
import { fixtureWrite, insertFixture, fixtureWriteRow, fixtureCount, requireRow } from "../sql-fixtures.js";
import { closePool } from "../../src/lib/pg-pool.js";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { resetDatabase, seededProduct } from "../helpers";

describe("category PostgreSQL constraints", () => {
  beforeEach(async () => {
    await resetDatabase();
    await fixtureWrite("DELETE FROM public.\"Category\" WHERE \"parentId\" IS DISTINCT FROM $1",[null]);
    await fixtureWrite("DELETE FROM public.\"Category\"",[]);
  });
  afterAll(() => closePool());

  it("rejects duplicate, second and orphan assignments; preserves product/media on reassignment", async () => {
    const root = await insertFixture("Category",{ name: "Indoor", slug: "indoor" });
    const first = await insertFixture("Category",{ name: "Office Plants", slug: "office-plants", parentId: root.id });
    const second = await insertFixture("Category",{ name: "Indoor Premium", slug: "indoor-premium", parentId: root.id });
    const product = await seededProduct("house-plant");
    await fixtureWrite("DELETE FROM public.\"ProductCategory\" WHERE \"productId\" IS NOT DISTINCT FROM $1",[product.id]);
    await insertFixture("ProductSpace",{ productId: product.id, space: "desk" });
    const before = await rows<ProductRow>("SELECT * FROM public.\"Product\" ORDER BY \"id\" ASC",[]);
    const mediaBefore = await rows<ProductMediaRow>("SELECT * FROM public.\"ProductMedia\" ORDER BY \"id\" ASC",[]);
    const spacesBefore = await rows<ProductSpaceRow>("SELECT * FROM public.\"ProductSpace\" ORDER BY \"productId\" ASC,\"space\" ASC",[]);
    const data = { productId: product.id, categoryId: first.id, ownerPriority: true, sortOrder: 12 };
    await insertFixture("ProductCategory",data);
    await expect(insertFixture("ProductCategory",data)).rejects.toMatchObject({ code: "23505" });
    await expect(insertFixture("ProductCategory",{ ...data, categoryId: second.id })).rejects.toMatchObject({ code: "23505" });
    await expect(insertFixture("ProductCategory",{ ...data, productId: "missing" })).rejects.toMatchObject({ code: "23503" });
    await expect(fixtureWrite("DELETE FROM public.\"Category\" WHERE \"id\" IS NOT DISTINCT FROM $1",[first.id])).rejects.toMatchObject({ code: "23503" });
    await expect(fixtureWrite("DELETE FROM public.\"Category\" WHERE \"id\" IS NOT DISTINCT FROM $1",[root.id])).rejects.toMatchObject({ code: "23503" });
    await fixtureWriteRow<ProductCategoryRow>("UPDATE public.\"ProductCategory\" SET \"categoryId\"=$1 WHERE \"productId\" IS NOT DISTINCT FROM $2 RETURNING *",[second.id,product.id]);
    expect(await fixtureCount("SELECT count(*) FROM public.\"ProductCategory\" WHERE \"productId\" IS NOT DISTINCT FROM $1",[product.id])).toBe(1);
    expect(await rows<ProductRow>("SELECT * FROM public.\"Product\" ORDER BY \"id\" ASC",[])).toEqual(before);
    expect(await rows<ProductMediaRow>("SELECT * FROM public.\"ProductMedia\" ORDER BY \"id\" ASC",[])).toEqual(mediaBefore);
    expect(await rows<ProductSpaceRow>("SELECT * FROM public.\"ProductSpace\" ORDER BY \"productId\" ASC,\"space\" ASC",[])).toEqual(spacesBefore);
    expect(await requireRow<ProductCategoryRow>("SELECT * FROM public.\"ProductCategory\" WHERE \"productId\" IS NOT DISTINCT FROM $1 LIMIT 1",[product.id])).toMatchObject({ categoryId: second.id, ownerPriority: true, sortOrder: 12 });
  });
});
