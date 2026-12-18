import { usesNetworkStorage } from "../../lib/storage-mode.js";
import { Router, type ErrorRequestHandler } from "express";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { rows, first, execute, transaction } from "../../lib/db-query.js";
import type { BlogArticleRow, BlogImageRow } from "../../lib/db-rows.js";
import type { QueryExecutor } from "../../lib/pg-transaction.js";
import { isConstraintViolation } from "../../lib/pg-errors.js";
import { safeDbInteger } from "../../lib/pg-values.js";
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
type Article = BlogArticleRow & {images:{id:string;alt:string}[]};
const images = `COALESCE((SELECT jsonb_agg(jsonb_build_object('id',i."id",'alt',i."alt") ORDER BY i."id") FROM public."BlogImage" i WHERE i."articleId"=a."id"),'[]'::jsonb) AS images`;
const articleFields = 'a."id",a."slug",a."title",a."excerpt",a."author",a."topic",a."language",a."coverId",a."publishedAt"';
function dto<T extends { content: string }>(article: T) { return { ...article, content: JSON.parse(article.content) }; }
async function readArticle(id:string,tx:QueryExecutor){
  const article=await first<Article>(`SELECT a.*,${images} FROM public."BlogArticle" a WHERE a."id"=$1`,[id],tx);
  if(!article)throw missing();return article;
}
blogRouter.get("/blog", async (request,response)=>{
  const language=request.query.language==="ar"?"ar":"en";
  const items=await rows(`SELECT ${articleFields},${images} FROM public."BlogArticle" a WHERE a."published" AND a."slug"<>$2 AND a."language"=$1 ORDER BY a."publishedAt" DESC LIMIT 100`,[language,"test-test"]);
  response.json({items});
});
blogRouter.get("/blog/:slug",async(request,response)=>{
  const article=await first<Article>(`SELECT a.*,${images} FROM public."BlogArticle" a WHERE a."slug"=$1 AND a."published"`,[String(request.params.slug)]);
  if(!article)throw missing();response.json(dto(article));
});
blogRouter.get("/admin/blog",async(_request,response)=>{
  response.json({items:(await rows<Article>(`SELECT a.*,${images} FROM public."BlogArticle" a ORDER BY a."updatedAt" DESC LIMIT 200`)).map(dto)});
});
blogRouter.post("/admin/blog",async(request,response)=>{
  const data=parse(articleInput,request.body);
  if(data.coverId||data.content.some(part=>part.type==="image"))throw new ApiError(400,"VALIDATION_ERROR","Save a draft before adding images");
  const id=randomUUID(),now=new Date();
  const result=await transaction(async tx=>{
    await execute('INSERT INTO public."BlogArticle" ("id","slug","title","excerpt","author","topic","language","content","coverId","published","publishedAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',[id,data.slug,data.title,data.excerpt,data.author,data.topic,data.language,JSON.stringify(data.content),data.coverId,data.published,data.published?now:null,now],tx);
    return readArticle(id,tx);
  });response.status(201).json(dto(result));
});
blogRouter.put("/admin/blog/:id",async(request,response)=>{
  const data=parse(articleInput,request.body),id=String(request.params.id);
  const result=await transaction(async tx=>{
    if(!await first('SELECT "id" FROM public."BlogArticle" WHERE "id"=$1 FOR UPDATE',[id],tx))throw missing();
    const article=await readArticle(id,tx),ids=new Set(article.images.map(i=>i.id));
    if((data.coverId&&!ids.has(data.coverId))||data.content.some(part=>part.type==="image"&&!ids.has(part.imageId)))throw new ApiError(400,"VALIDATION_ERROR","Images must belong to this article");
    const now=new Date();
    await execute('UPDATE public."BlogArticle" SET "slug"=$1,"title"=$2,"excerpt"=$3,"author"=$4,"topic"=$5,"language"=$6,"content"=$7,"coverId"=$8,"published"=$9,"publishedAt"=$10,"updatedAt"=$11 WHERE "id"=$12',[data.slug,data.title,data.excerpt,data.author,data.topic,data.language,JSON.stringify(data.content),data.coverId,data.published,data.published?article.publishedAt??now:null,now,id],tx);
    return readArticle(id,tx);
  });response.json(dto(result));
});
blogRouter.delete("/admin/blog/:id",async(request,response)=>{
  // Database cascade removes image access. Private objects remain for audited cleanup.
  await execute('DELETE FROM public."BlogArticle" WHERE "id"=$1',[String(request.params.id)]);response.status(204).end();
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
  const article = await first<{id:string;imageCount:string}>(`SELECT a."id",(SELECT count(*) FROM public."BlogImage" i WHERE i."articleId"=a."id") AS "imageCount" FROM public."BlogArticle" a WHERE a."id"=$1`,[String(request.params.id)]);
  if (!article) throw missing();
  if (safeDbInteger(article.imageCount) >= 30) throw new ApiError(400, "VALIDATION_ERROR", "An article can have at most 30 images");
  const parsed = parseProductImageDataUrl(data.dataUrl);
  let source = data.dataUrl;
  if (usesNetworkStorage()) {
    const config = await privateStorage();
    source = `blog/${article.id}/${randomUUID()}.${parsed.extension}`;
    const upload = await fetch(objectPathUrl(config.baseUrl, config.bucket, source), { method: "POST", headers: { ...config.headers, "Content-Type": parsed.mimeType, "x-upsert": "false" }, body: new Uint8Array(parsed.bytes), signal: AbortSignal.timeout(20000) });
    if (!upload.ok) throw new ApiError(502, "IMAGE_UPLOAD_FAILED", "Blog image could not be stored");
  }
  // Local Storage mode follows the existing product-image development fallback; production stores only private object paths.
  const image=await transaction(async tx=>{
    if(!await first('SELECT "id" FROM public."BlogArticle" WHERE "id"=$1 FOR UPDATE',[article.id],tx))throw missing();
    const count=await first<{count:string}>('SELECT count(*) AS count FROM public."BlogImage" WHERE "articleId"=$1',[article.id],tx);
    if(safeDbInteger(count?.count??0)>=30)throw new ApiError(400,"VALIDATION_ERROR","An article can have at most 30 images");
    return first<Pick<BlogImageRow,"id"|"alt">>('INSERT INTO public."BlogImage" ("id","articleId","source","mimeType","alt") VALUES ($1,$2,$3,$4,$5) RETURNING "id","alt"',[randomUUID(),article.id,source,parsed.mimeType,data.alt],tx);
  });response.status(201).json(image);
});
async function sendImage(id: string, admin: boolean, response: import("express").Response) {
  const image = await first<BlogImageRow>(`SELECT i.* FROM public."BlogImage" i JOIN public."BlogArticle" a ON a."id"=i."articleId" WHERE i."id"=$1 AND ($2::boolean OR a."published")`,[id,admin]);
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
  if (isConstraintViolation(error,"23505","BlogArticle_slug_key")) next(new ApiError(409, "SLUG_IN_USE", "Another article already uses this URL slug"));
  else next(error);
};
blogRouter.use(articleErrors);
