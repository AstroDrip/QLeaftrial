import { randomUUID } from "node:crypto";
import { CATEGORY_TREE } from "../../lib/category-hierarchy.js";
import { SHOP_CATEGORIES } from "../../lib/shop-categories.js";
import { execute, first } from "../../lib/db-query.js";
import type { QueryExecutor } from "../../lib/pg-transaction.js";

/** Ensure the canonical tree without overwriting owner labels or positions. Called on the same transaction. */
export async function ensureCategoryTree(tx: QueryExecutor): Promise<Map<string,string>> {
  const ids = new Map<string,string>();
  for (const definition of CATEGORY_TREE) {
    const parentId = definition.parentSlug ? ids.get(definition.parentSlug)! : null;
    await execute('INSERT INTO public."Category" ("id","slug","name","nameAr","parentId","sortOrder","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT ("slug") DO NOTHING', [randomUUID(),definition.slug,definition.name,SHOP_CATEGORIES.find(c=>c.key===definition.slug)?.ar ?? null,parentId,definition.sortOrder,new Date()],tx);
    const category = await first<{id:string;parentId:string|null}>('SELECT "id","parentId" FROM public."Category" WHERE "slug"=$1 FOR UPDATE',[definition.slug],tx);
    if (!category || category.parentId!==parentId) throw new Error(`Existing category hierarchy differs: ${definition.slug}`);
    ids.set(definition.slug,category.id);
  }
  return ids;
}
