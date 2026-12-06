import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { isAssignableCategory } from "../../lib/category-hierarchy.js";
import { ensureCategories } from "../../lib/category-reconciliation.js";
import { ApiError } from "../../middleware/error-handler.js";
import { requireAdmin } from "../auth/auth.middleware.js";
import { invalidateProductSearchIndex } from "./product-search-index.js";

export const productCategoriesRouter = Router();
productCategoriesRouter.use("/admin/product-category", requireAdmin, (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
productCategoriesRouter.get("/admin/product-category/:id", async (req, res) => {
  const product = await prisma.product.findUnique({ where: { id: req.params.id }, select: { categories: { include: { category: true } } } });
  if (!product) throw new ApiError(404, "NOT_FOUND", "Product not found");
  const link = product.categories[0];
  res.json(link ? { slug: link.category.slug, ownerPriority: link.ownerPriority, sortOrder: link.sortOrder, reviewRequired: link.reviewRequired, reviewNote: link.reviewNote } : null);
});
productCategoriesRouter.put("/admin/product-category/:id", async (req, res) => {
  const parsed = z.object({ slug: z.string().refine(isAssignableCategory), ownerPriority: z.boolean(), sortOrder: z.number().int().min(0).max(2147483647) }).strict().safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Choose one supplied subcategory or Garden Materials");
  await prisma.$transaction(async tx => {
    if (!await tx.product.findUnique({ where: { id: req.params.id }, select: { id: true } })) throw new ApiError(404, "NOT_FOUND", "Product not found");
    const ids = await ensureCategories(tx);
    const { slug, ...placement } = parsed.data;
    const categoryId = ids.get(slug)!;
    await tx.productCategory.upsert({ where: { productId: req.params.id }, create: { productId: req.params.id, categoryId, ...placement }, update: { categoryId, ...placement } });
    await tx.category.update({ where: { id: categoryId }, data: { updatedAt: new Date() } });
  });
  invalidateProductSearchIndex();
  res.json({ saved: true });
});
