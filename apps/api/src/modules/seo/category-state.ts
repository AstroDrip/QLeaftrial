import { first } from "../../lib/db-query.js";
import { categoryDescendantSlugs } from "../../lib/category-hierarchy.js";
import type { CategorySeoState } from "../../lib/category-seo.js";
import { countPublicProducts } from "../products/public-product.repository.js";

export async function categorySeoState(slug: string): Promise<CategorySeoState> {
  try {
    const row = await first<{ active: boolean }>(`WITH RECURSIVE selected AS (
      SELECT "id","parentId","isActive" FROM public."Category" WHERE "slug"=$1
    ), ancestors AS (
      SELECT "id","parentId","isActive" FROM selected
      UNION ALL SELECT parent."id",parent."parentId",parent."isActive"
      FROM public."Category" parent JOIN ancestors child ON parent."id"=child."parentId"
    )
    SELECT NOT EXISTS (SELECT 1 FROM ancestors WHERE "isActive"=false) AS active FROM selected`, [slug]);
    if (!row) return { kind: "invalid" };
    if (!row.active) return { kind: "inactive" };
    const count = await countPublicProducts({ categorySlugs: categoryDescendantSlugs(slug) });
    return count > 0 ? { kind: "populated", count } : { kind: "empty" };
  } catch {
    return { kind: "unavailable" };
  }
}
