import { Router } from "express";
import { z } from "zod";
import { first, execute, transaction } from "../../lib/db-query.js";
import { isAssignableCategory } from "../../lib/category-hierarchy.js";
import { ensureCategoryTree } from "./category.repository.js";
import { ApiError } from "../../middleware/error-handler.js";
import { requireAdmin } from "../auth/auth.middleware.js";
import { invalidateProductSearchIndex } from "./product-search-index.js";

export const productCategoriesRouter = Router();
productCategoriesRouter.use("/admin/product-category", requireAdmin, (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
productCategoriesRouter.get("/admin/product-category/:id", async (req, res) => {
  const product = await first<{id:string;slug:string|null;ownerPriority:boolean|null;sortOrder:number|null;reviewRequired:boolean|null;reviewNote:string|null}>(`SELECT p."id",c."slug",pc."ownerPriority",pc."sortOrder",pc."reviewRequired",pc."reviewNote" FROM public."Product" p LEFT JOIN public."ProductCategory" pc ON pc."productId"=p."id" LEFT JOIN public."Category" c ON c."id"=pc."categoryId" WHERE p."id"=$1`, [String(req.params.id)]);
  if (!product) throw new ApiError(404, "NOT_FOUND", "Product not found");
  const {id: _id, ...link} = product;
  res.json(link.slug ? link : null);
});
productCategoriesRouter.put("/admin/product-category/:id", async (req, res) => {
  const parsed = z.object({ slug: z.string().refine(isAssignableCategory), ownerPriority: z.boolean(), sortOrder: z.number().int().min(0).max(2147483647) }).strict().safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Choose one supplied subcategory or Garden Materials");
  await transaction(async tx => {
    if (!await first('SELECT "id" FROM public."Product" WHERE "id"=$1 FOR UPDATE', [String(req.params.id)],tx)) throw new ApiError(404, "NOT_FOUND", "Product not found");
    const ids = await ensureCategoryTree(tx);
    const { slug, ownerPriority, sortOrder } = parsed.data;
    const categoryId = ids.get(slug)!;
    await execute(`INSERT INTO public."ProductCategory" ("productId","categoryId","ownerPriority","sortOrder") VALUES ($1,$2,$3,$4) ON CONFLICT ("productId") DO UPDATE SET "categoryId"=EXCLUDED."categoryId","ownerPriority"=EXCLUDED."ownerPriority","sortOrder"=EXCLUDED."sortOrder"`, [String(req.params.id),categoryId,ownerPriority,sortOrder],tx);
    await execute('UPDATE public."Category" SET "updatedAt"=$1 WHERE "id"=$2',[new Date(),categoryId],tx);
  }, { attempts: 3 });
  invalidateProductSearchIndex();
  res.json({ saved: true });
});
