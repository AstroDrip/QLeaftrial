import { Router } from "express";
import { z } from "zod";
import { first, execute, transaction } from "../../lib/db-query.js";
import { SHOP_SPACES } from "../../lib/shop-spaces.js";
import { ApiError } from "../../middleware/error-handler.js";
import { requireAdmin } from "../auth/auth.middleware.js";

export const productSpacesRouter = Router();
productSpacesRouter.use("/admin/product-spaces", requireAdmin, (_request, response, next) => { response.setHeader("Cache-Control", "no-store"); next(); });
productSpacesRouter.get("/admin/product-spaces/:id", async (request, response) => {
  const product = await first<{spaces:string[]}>(`SELECT ARRAY(SELECT s."space" FROM public."ProductSpace" s WHERE s."productId"=p."id" ORDER BY s."space") AS spaces FROM public."Product" p WHERE p."id"=$1`, [String(request.params.id)]);
  if (!product) throw new ApiError(404, "NOT_FOUND", "Product not found");
  response.json({ spaces: product.spaces });
});
productSpacesRouter.put("/admin/product-spaces/:id", async (request, response) => {
  const parsed = z.object({ spaces: z.array(z.enum(SHOP_SPACES.map(space => space.key))).max(SHOP_SPACES.length) }).strict().safeParse(request.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Choose supported space classifications");
  const spaces = [...new Set(parsed.data.spaces)];
  await transaction(async tx => {
    const product = await first<{id:string}>('SELECT "id" FROM public."Product" WHERE "id"=$1 FOR UPDATE',[String(request.params.id)],tx);
    if (!product) throw new ApiError(404, "NOT_FOUND", "Product not found");
    await execute('DELETE FROM public."ProductSpace" WHERE "productId"=$1',[product.id],tx);
    if (spaces.length) await execute('INSERT INTO public."ProductSpace" ("productId","space") SELECT $1,space FROM unnest($2::text[]) AS t(space)',[product.id,spaces],tx);
    await execute('UPDATE public."Product" SET "updatedAt"=$1 WHERE "id"=$2',[new Date(),product.id],tx);
  }, { attempts: 3 });
  response.json({ spaces });
});
