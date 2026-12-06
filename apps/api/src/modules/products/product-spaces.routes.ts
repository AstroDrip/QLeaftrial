import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { SHOP_SPACES } from "../../lib/shop-spaces.js";
import { ApiError } from "../../middleware/error-handler.js";
import { requireAdmin } from "../auth/auth.middleware.js";

export const productSpacesRouter = Router();
productSpacesRouter.use("/admin/product-spaces", requireAdmin, (_request, response, next) => { response.setHeader("Cache-Control", "no-store"); next(); });
productSpacesRouter.get("/admin/product-spaces/:id", async (request, response) => {
  const product = await prisma.product.findUnique({ where: { id: request.params.id }, select: { spaces: { select: { space: true } } } });
  if (!product) throw new ApiError(404, "NOT_FOUND", "Product not found");
  response.json({ spaces: product.spaces.map(item => item.space) });
});
productSpacesRouter.put("/admin/product-spaces/:id", async (request, response) => {
  const parsed = z.object({ spaces: z.array(z.enum(SHOP_SPACES.map(space => space.key))).max(SHOP_SPACES.length) }).strict().safeParse(request.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Choose supported space classifications");
  const spaces = [...new Set(parsed.data.spaces)];
  await prisma.$transaction(async tx => {
    const product = await tx.product.findUnique({ where: { id: request.params.id }, select: { id: true } });
    if (!product) throw new ApiError(404, "NOT_FOUND", "Product not found");
    await tx.productSpace.deleteMany({ where: { productId: product.id } });
    if (spaces.length) await tx.productSpace.createMany({ data: spaces.map(space => ({ productId: product.id, space })) });
    // Makes catalogue versions reflect classification changes without changing product identity.
    await tx.product.update({ where: { id: product.id }, data: { updatedAt: new Date() } });
  });
  response.json({ spaces });
});
