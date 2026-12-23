import { first, rows } from "../../lib/db-query.js";
import { ApiError } from "../../middleware/error-handler.js";

const PRODUCT_REVIEW_LIMIT = 30;
type ProductReviewRecord = {
  id: string; customerName: string; body: string; rating: number; imageUrl: string | null;
  reviewedAt: Date | null; createdAt: Date; verifiedPurchase: boolean;
};

/** Public, published-only review data shared by the storefront endpoint and server-rendered SEO. */
export async function listProductReviews(productId: string) {
  const product = await first<{ id: string }>(`SELECT "id" FROM public."Product" WHERE "id"=$1 AND "published"=true`, [productId]);
  if (!product) throw new ApiError(404, "PRODUCT_NOT_FOUND", "Product not found");
  const productMatch = `(r."productId"=$1 OR EXISTS (SELECT 1 FROM public."ReviewProduct" rp WHERE rp."reviewId"=r."id" AND rp."productId"=$1))`;
  const aggregate = await first<{ averageRating: string; reviewCount: string }>(
    `SELECT COALESCE(ROUND(AVG(r."rating")::numeric,2),0)::text AS "averageRating",COUNT(*)::text AS "reviewCount"
     FROM public."Review" r WHERE ${productMatch} AND r."published"=true`, [productId],
  );
  const distributionRows = await rows<{ rating: number; count: string }>(
    `SELECT r."rating",COUNT(*)::text AS "count" FROM public."Review" r
     WHERE ${productMatch} AND r."published"=true GROUP BY r."rating"`, [productId],
  );
  const distribution: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const item of distributionRows) if (item.rating >= 1 && item.rating <= 5) distribution[item.rating as 1 | 2 | 3 | 4 | 5] = Number(item.count);
  const items = await rows<ProductReviewRecord>(
    `SELECT r."id",r."customerName",r."body",r."rating",r."imageUrl",r."reviewedAt",r."createdAt",
            (r."orderItemId" IS NOT NULL OR r."orderId" IS NOT NULL) AS "verifiedPurchase"
     FROM public."Review" r WHERE ${productMatch} AND r."published"=true
     ORDER BY COALESCE(r."reviewedAt",r."createdAt") DESC,r."id" ASC LIMIT $2`, [productId, PRODUCT_REVIEW_LIMIT],
  );
  return {
    summary: { averageRating: Number(aggregate?.averageRating ?? 0), reviewCount: Number(aggregate?.reviewCount ?? 0), distribution },
    items: items.map(item => ({ id: item.id, customerName: item.customerName, body: item.body, rating: item.rating,
      imageUrl: item.imageUrl, reviewedAt: (item.reviewedAt ?? item.createdAt).toISOString().slice(0, 10), verifiedPurchase: item.verifiedPurchase })),
  };
}
