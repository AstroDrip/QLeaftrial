import { Router, type ErrorRequestHandler } from "express";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { prisma } from "../../lib/prisma.js";
import { ApiError } from "../../middleware/error-handler.js";
import { requireAdmin } from "../auth/auth.middleware.js";
import { objectPathUrl, parseProductImageDataUrl, productImageStorageConfig, storageHeaders } from "../admin/product-image-storage.js";

const block = z.discriminatedUnion("type", [
  z.object({ type: z.enum(["paragraph", "heading", "quote", "list"]), text: z.string().max(10000) }).strict(),
  z.object({ type: z.literal("image"), imageId: z.string().min(1).max(100), text: z.string().max(500) }).strict(),
]);
export const articleInput = z.object({
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(140),
  title: z.string().trim().min(1).max(180),
  excerpt: z.string().trim().max(500),
  author: z.string().trim().max(120),
  topic: z.string().trim().max(80),
  language: z.enum(["en", "ar"]),
  content: z.array(block).max(100),
  coverId: z.string().max(100).nullable(),
  published: z.boolean(),
}).strict().refine(value => !value.published || (value.author && value.excerpt && value.content.some(part => part.text.trim())), "Publishing requires an author, excerpt and article content");

export const blogRouter = Router();
function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiError(400, "VALIDATION_ERROR", result.error.issues[0]?.message ?? "Invalid article");
  return result.data;
}
// Unpublishing takes effect on the next request; drafts never enter shared caches.
blogRouter.use(["/blog", "/admin/blog"], (_request, response, next) => { response.setHeader("Cache-Control", "no-store"); next(); });
blogRouter.use("/admin/blog", requireAdmin);
const missing = () => new ApiError(404, "NOT_FOUND", "Article not found");
const imageFields = { id: true, alt: true } as const;
const include = { images: { select: imageFields } } as const;
function dto<T extends { content: string }>(article: T) { return { ...article, content: JSON.parse(article.content) }; }

blogRouter.get("/blog", async (request, response) => {
  const language = request.query.language === "ar" ? "ar" : "en";
  const items = await prisma.blogArticle.findMany({ where: { published: true, language }, orderBy: { publishedAt: "desc" }, take: 100, select: { id: true, slug: true, title: true, excerpt: true, author: true, topic: true, language: true, coverId: true, publishedAt: true, images: { select: imageFields } } });
  response.json({ items });
});
blogRouter.get("/blog/:slug", async (request, response) => {
  const article = await prisma.blogArticle.findFirst({ where: { slug: request.params.slug, published: true }, include });
  if (!article) throw missing();
  response.json(dto(article));
});
blogRouter.get("/admin/blog", async (_request, response) => {
  response.json({ items: (await prisma.blogArticle.findMany({ include, orderBy: { updatedAt: "desc" }, take: 200 })).map(dto) });
});
blogRouter.post("/admin/blog", async (request, response) => {
  const data = parse(articleInput, request.body);
  if (data.coverId || data.content.some(part => part.type === "image")) throw new ApiError(400, "VALIDATION_ERROR", "Save a draft before adding images");
  response.status(201).json(dto(await prisma.blogArticle.create({ data: { ...data, content: JSON.stringify(data.content), publishedAt: data.published ? new Date() : null }, include })));
});
blogRouter.put("/admin/blog/:id", async (request, response) => {
  const data = parse(articleInput, request.body);
  const article = await prisma.blogArticle.findUnique({ where: { id: request.params.id }, include });
  if (!article) throw missing();
  const ids = new Set(article.images.map(image => image.id));
  if ((data.coverId && !ids.has(data.coverId)) || data.content.some(part => part.type === "image" && !ids.has(part.imageId))) throw new ApiError(400, "VALIDATION_ERROR", "Images must belong to this article");
  response.json(dto(await prisma.blogArticle.update({ where: { id: article.id }, data: { ...data, content: JSON.stringify(data.content), publishedAt: data.published ? article.publishedAt ?? new Date() : null }, include })));
});
blogRouter.delete("/admin/blog/:id", async (request, response) => {
  // Database cascade removes image access. Storage objects remain private for a later audited cleanup.
  await prisma.blogArticle.deleteMany({ where: { id: request.params.id } });
  response.status(204).end();
});

async function privateStorage() {
  const config = productImageStorageConfig();
  const bucket = process.env.SUPABASE_BLOG_IMAGE_BUCKET?.trim();
  if (!bucket) throw new ApiError(503, "BLOG_STORAGE_UNAVAILABLE", "A private blog image bucket must be configured");
  const headers = storageHeaders(config.apiKey, config.legacyBearer);
  const check = await fetch(`${config.baseUrl}/storage/v1/bucket/${encodeURIComponent(bucket)}`, { headers, signal: AbortSignal.timeout(10000) });
  if (!check.ok || (await check.json() as { public?: boolean }).public !== false) throw new ApiError(503, "BLOG_STORAGE_UNAVAILABLE", "Blog images require a private storage bucket");
  return { ...config, bucket, headers };
}
blogRouter.post("/admin/blog/:id/images", async (request, response) => {
  const data = parse(z.object({ dataUrl: z.string().max(2800000), alt: z.string().trim().min(1).max(300) }).strict(), request.body);
  const article = await prisma.blogArticle.findUnique({ where: { id: request.params.id }, select: { id: true, _count: { select: { images: true } } } });
  if (!article) throw missing();
  if (article._count.images >= 30) throw new ApiError(400, "VALIDATION_ERROR", "An article can have at most 30 images");
  const parsed = parseProductImageDataUrl(data.dataUrl);
  let source = data.dataUrl;
  if (process.env.QLEAVES_DATABASE_PROVIDER === "postgresql") {
    const config = await privateStorage();
    source = `blog/${article.id}/${randomUUID()}.${parsed.extension}`;
    const upload = await fetch(objectPathUrl(config.baseUrl, config.bucket, source), { method: "POST", headers: { ...config.headers, "Content-Type": parsed.mimeType, "x-upsert": "false" }, body: new Uint8Array(parsed.bytes), signal: AbortSignal.timeout(20000) });
    if (!upload.ok) throw new ApiError(502, "IMAGE_UPLOAD_FAILED", "Blog image could not be stored");
  }
  // SQLite follows the existing product-image development fallback; production stores only private object paths.
  response.status(201).json(await prisma.blogImage.create({ data: { articleId: article.id, source, mimeType: parsed.mimeType, alt: data.alt }, select: imageFields }));
});
async function sendImage(id: string, admin: boolean, response: import("express").Response) {
  const image = await prisma.blogImage.findFirst({ where: { id, ...(admin ? {} : { article: { published: true } }) } });
  if (!image) throw missing();
  response.setHeader("Content-Type", image.mimeType);
  response.setHeader("X-Content-Type-Options", "nosniff");
  if (image.source.startsWith("data:")) { response.send(parseProductImageDataUrl(image.source).bytes); return; }
  const config = await privateStorage();
  const stored = await fetch(objectPathUrl(config.baseUrl, config.bucket, image.source), { headers: config.headers, signal: AbortSignal.timeout(10000) });
  if (!stored.ok) throw missing();
  response.send(Buffer.from(await stored.arrayBuffer()));
}
blogRouter.get("/blog/images/:id", async (request, response) => { await sendImage(request.params.id, false, response); });
blogRouter.get("/admin/blog/images/:id", async (request, response) => { await sendImage(request.params.id, true, response); });
const articleErrors: ErrorRequestHandler = (error, _request, _response, next) => {
  if (error && typeof error === "object" && "code" in error && error.code === "P2002") next(new ApiError(409, "SLUG_IN_USE", "Another article already uses this URL slug"));
  else next(error);
};
blogRouter.use(articleErrors);
