import { Router } from "express";
import { first } from "../../lib/db-query.js";
import { SITE_URL, localizedPath, hasArabicProductCopy, type PublicLanguage } from "../../lib/public-language.js";
import { categoryName, canonicalCategory } from "../../lib/shop-categories.js";
import { categoryIntro } from "../../lib/category-intros.js";

export type PageMetadata = { title: string; description: string; path?: string; language: PublicLanguage; translated?: boolean; noIndex?: boolean; image?: string; type?: "product" | "article" | "website" };
const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const shareImage = SITE_URL + "/brand/qleaves-share.png";
function publicImage(value?: string | null) {
  try { const url = new URL(value || shareImage, SITE_URL); return ["https:", "http:"].includes(url.protocol) ? url.href : shareImage; } catch { return shareImage; }
}

/** Only the initial document head is changed; the React app, bootstrap and hashed assets stay intact. */
export function renderPageShell(shell: string, metadata: PageMetadata): string {
  const title = `${metadata.title} | QLeaves`;
  const canonical = metadata.path ? SITE_URL + localizedPath(metadata.path, metadata.translated === false ? "en" : metadata.language) : undefined;
  const image = publicImage(metadata.image);
  let html = shell.replace(/<html lang="[^"<>]*"(?: dir="[^"<>]*")?>/i, `<html lang="${metadata.language}" dir="${metadata.language === "ar" ? "rtl" : "ltr"}">`)
    .replace(/<title>[^<]*<\/title>/i, () => `<title>${escape(title)}</title>`);
  const meta = (key: "name" | "property", name: string, value: string) => {
    const pattern = new RegExp(`<meta ${key}="${name}"[^>]*>`, "i");
    const tag = `<meta ${key}="${name}" content="${escape(value)}" data-qleaves-seo="true" />`;
    html = pattern.test(html) ? html.replace(pattern, () => tag) : html.replace("</head>", () => tag + "\n</head>");
  };
  meta("name", "description", metadata.description); meta("name", "robots", metadata.noIndex ? "noindex, follow" : "index, follow");
  meta("property", "og:title", title); meta("property", "og:description", metadata.description);
  meta("property", "og:type", metadata.type ?? "website"); meta("property", "og:image", image);
  meta("property", "og:locale", metadata.language === "ar" ? "ar_QA" : "en_QA");
  if (image !== shareImage) html = html.replace(/<meta property="og:image:(?:width|height)"[^>]*>/gi, "");
  // The shared shell intentionally has no canonical. Remove a legacy tag defensively.
  html = html.replace(/<link rel="canonical"[^>]*>/gi, "").replace(/<link rel="alternate"[^>]*hreflang[^>]*>/gi, "");
  if (canonical) {
    meta("property", "og:url", canonical);
    const links = [`<link rel="canonical" href="${escape(canonical)}" data-qleaves-seo="true" />`];
    if (metadata.translated && !metadata.noIndex && metadata.path) {
      for (const [code, language] of [["en-QA", "en"], ["ar-QA", "ar"], ["x-default", "en"]] as const) {
        links.push(`<link rel="alternate" hreflang="${code}" href="${escape(SITE_URL + localizedPath(metadata.path, language))}" data-qleaves-seo="true" />`);
      }
    }
    html = html.replace("</head>", () => links.join("\n") + "\n</head>");
  } else html = html.replace(/<meta property="og:url"[^>]*>/gi, "");
  return html;
}

function catalogueMetadata(url: URL, language: PublicLanguage): PageMetadata {
  const search = url.searchParams, isArabic = language === "ar";
  const requested = search.get("category");
  const category = requested ? canonicalCategory(requested) : undefined;
  const intro = categoryIntro(category, language);
  const rawPage = search.get("page");
  const page = Number(rawPage ?? 1) || 1;
  const invalidPage = rawPage !== null && (!/^\d+$/.test(rawPage) || !Number.isSafeInteger(Number(rawPage)) || Number(rawPage) < 1);
  const canonical = new URLSearchParams();
  if (intro && category) canonical.set("category", category);
  if (page > 1 && Number.isInteger(page)) canonical.set("page", String(page));
  const title = intro && category ? `${categoryName(category, language)} ${isArabic ? "في قطر" : "in Qatar"}` : category ? categoryName(category, language) : isArabic ? "تسوق النباتات في قطر" : "Shop Plants in Qatar";
  return { title: title + (page > 1 && Number.isInteger(page) ? ` · ${isArabic ? "صفحة" : "Page"} ${page}` : ""),
    description: intro ?? (isArabic ? "تسوق نباتات QLeaves الداخلية والخارجية ومستلزماتها مع التوصيل داخل قطر." : "Shop QLeaves indoor and outdoor plants and plant care essentials, delivered across Qatar."),
    path: canonical.size ? `/shop?${canonical}` : "/shop", language, translated: true,
    noIndex: Boolean(category && !intro) || invalidPage || ["q", "space", "light", "placement", "size", "price", "sort"].some(key => Boolean(search.get(key))) };
}
async function withDeadline<T>(task: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([task, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Page metadata timed out")), 4000); })]); }
  finally { clearTimeout(timer); }
}

/** Mounted only in the deployment entry point. The test can inject a shell without production credentials. */
export function createPageMetadataRouter(loadShell: () => Promise<string>) {
  const router = Router();
  router.get(["/shop", "/plants/:slug", "/blog/:slug"], async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    const language: PublicLanguage = request.query.lang === "ar" ? "ar" : "en";
    let shell: string;
    try { shell = await loadShell(); if (!shell.includes('id="root"') || !shell.includes("</head>")) throw new Error("Invalid built HTML shell"); }
    catch { response.setHeader("Retry-After", "5"); response.status(503).type("text/plain").send("QLeaves is temporarily unavailable. Please try again."); return; }
    const send = (status: number, metadata: PageMetadata) => { response.status(status).type("html").send(renderPageShell(shell, metadata)); };
    const missing = () => send(404, { title: language === "ar" ? "الصفحة غير موجودة" : "Page not found", description: language === "ar" ? "الصفحة غير موجودة." : "This QLeaves page does not exist.", language, noIndex: true });
    try {
      if (request.path === "/shop" || request.path === "/shop/") { send(200, catalogueMetadata(new URL(request.originalUrl, SITE_URL), language)); return; }
      const slug = request.params.slug;
      if (typeof slug !== "string" || !slug || slug.length > 160) { missing(); return; }
      if (request.path.startsWith("/plants/")) {
        const product = await withDeadline(first<{slug:string;name:string;nameAr:string|null;description:string;descriptionAr:string|null;image:string|null}>(`SELECT p."slug",p."name",p."nameAr",p."description",p."descriptionAr",(SELECT m."url" FROM public."ProductMedia" m WHERE m."productId"=p."id" ORDER BY m."sortOrder" LIMIT 1) AS image FROM public."Product" p WHERE p."slug"=$1 AND p."published"`,[slug]));
        if (!product) { missing(); return; }
        const name = language === "ar" ? product.nameAr?.trim() || product.name : product.name;
        const description = language === "ar" ? product.descriptionAr?.trim() || product.description : product.description;
        send(200, { title: `${name} ${language === "ar" ? "في قطر" : "in Qatar"}`, description, path: `/plants/${encodeURIComponent(product.slug)}`, language, translated: hasArabicProductCopy(product), image: product.image ?? undefined, type: "product" });
        return;
      }
      const article = await withDeadline(first<{slug:string;title:string;excerpt:string;language:string;coverId:string|null}>('SELECT "slug","title","excerpt","language","coverId" FROM public."BlogArticle" WHERE "slug"=$1 AND "published"',[slug]));
      if (!article) { missing(); return; }
      send(200, { title: article.title, description: article.excerpt, path: `/blog/${encodeURIComponent(article.slug)}`, language: article.language === "ar" ? "ar" : "en", image: article.coverId ? `/api/v1/blog/images/${encodeURIComponent(article.coverId)}` : undefined, type: "article" });
    } catch {
      // An outage is not an absent product. The SPA shell still permits existing saved-catalogue recovery.
      response.setHeader("Retry-After", "5");
      send(503, { title: language === "ar" ? "غير متاح مؤقتًا" : "Temporarily unavailable", description: language === "ar" ? "يرجى المحاولة مرة أخرى." : "Please try again shortly.", language });
    }
  });
  return router;
}
