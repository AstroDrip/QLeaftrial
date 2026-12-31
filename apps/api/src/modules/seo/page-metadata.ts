import { Router } from "express";
import { first } from "../../lib/db-query.js";
import { SITE_URL, localizedPath, hasArabicProductCopy, type PublicLanguage } from "../../lib/public-language.js";
import { categoryName, canonicalCategory, findShopCategory } from "../../lib/shop-categories.js";
import { categoryIntro } from "../../lib/category-intros.js";
import { publicPageSeo } from "../../lib/public-page-seo.js";
import { serializeSchemaGraph } from "../../lib/seo-structured-data.js";
import { findProductBySlug } from "../products/product.service.js";
import { listProductReviews } from "../reviews/public-review.service.js";
import { categorySeoDecision } from "../../lib/category-seo.js";
import { categorySeoState } from "./category-state.js";
import { optionalOrderingSetting } from "./optional-settings.js";

export type PageMetadata = { title: string; description: string; path?: string; language: PublicLanguage; translated?: boolean; noIndex?: boolean; image?: string; type?: "product" | "article" | "website"; structuredData?: unknown[] };
const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const shareImage = SITE_URL + "/brand/qleaves-share-life-in-every-leaf.svg";
function publicImage(value?: string | null) {
  try { const url = new URL(value || shareImage, SITE_URL); return ["https:", "http:"].includes(url.protocol) ? url.href : shareImage; } catch { return shareImage; }
}
function projectArabicCopy(value: string | null): { title?: string; excerpt?: string } {
  if (!value) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const project = parsed as Record<string, unknown>;
    const title = typeof project.titleAr === "string" && project.titleAr ? project.titleAr : undefined;
    const excerpt = typeof project.excerptAr === "string" && project.excerptAr ? project.excerptAr : undefined;
    return { title, excerpt };
  } catch { return {}; }
}

/** Only the initial document head is changed; the React app, bootstrap and hashed assets stay intact. */
export function renderPageShell(shell: string, metadata: PageMetadata, route?: string): string {
  const title = `${metadata.title} | QLeaves`;
  const canonical = metadata.path ? SITE_URL + localizedPath(metadata.path, metadata.translated === false ? "en" : metadata.language) : undefined;
  const image = publicImage(metadata.image);
  let html = shell.replace(/<html lang="[^"<>]*"(?: dir="[^"<>]*")?>/i, `<html lang="${metadata.language}" dir="${metadata.language === "ar" ? "rtl" : "ltr"}">`)
    .replace(/<title>[^<]*<\/title>/i, () => `<title>${escape(title)}</title>`);
  if (route) html = html.replace("</head>", () => '<meta name="qleaves-server-route" content="' + escape(route) + '" />\n</head>');
  const meta = (key: "name" | "property", name: string, value: string) => {
    const pattern = new RegExp(`<meta ${key}="${name}"[^>]*>`, "i");
    const tag = `<meta ${key}="${name}" content="${escape(value)}" data-qleaves-seo="true" />`;
    html = pattern.test(html) ? html.replace(pattern, () => tag) : html.replace("</head>", () => tag + "\n</head>");
  };
  meta("name", "description", metadata.description); meta("name", "robots", metadata.noIndex ? "noindex, follow" : "index, follow");
  meta("property", "og:title", title); meta("property", "og:description", metadata.description);
  meta("property", "og:type", metadata.type ?? "website"); meta("property", "og:image", image);
  meta("property", "og:locale", metadata.language === "ar" ? "ar_QA" : "en_QA");
  meta("name", "twitter:card", "summary_large_image");
  meta("name", "twitter:title", title);
  meta("name", "twitter:description", metadata.description);
  meta("name", "twitter:image", image);
  if (image !== shareImage) html = html.replace(/<meta property="og:image:(?:width|height)"[^>]*>/gi, "");
  // The shared shell intentionally has no canonical. Remove a legacy tag defensively.
  html = html.replace(/<link rel="canonical"[^>]*>/gi, "").replace(/<link rel="alternate"[^>]*hreflang[^>]*>/gi, "");
  if (canonical) {
    meta("property", "og:url", canonical);
    meta("name", "twitter:url", canonical);
    const links = [`<link rel="canonical" href="${escape(canonical)}" data-qleaves-seo="true" />`];
    if (metadata.translated && !metadata.noIndex && metadata.path) {
      for (const [code, language] of [["en-QA", "en"], ["ar-QA", "ar"], ["x-default", "en"]] as const) {
        links.push(`<link rel="alternate" hreflang="${code}" href="${escape(SITE_URL + localizedPath(metadata.path, language))}" data-qleaves-seo="true" />`);
      }
    }
    html = html.replace("</head>", () => links.join("\n") + "\n</head>");
  } else html = html.replace(/<meta property="og:url"[^>]*>/gi, "").replace(/<meta name="twitter:url"[^>]*>/gi, "");
  const jsonLd = `<script type="application/ld+json" data-qleaves-seo="true">${serializeSchemaGraph(metadata.structuredData ?? [])}</script>`;
  const schemaPattern = /<script type="application\/ld\+json" data-qleaves-seo="true">[\s\S]*?<\/script>/i;
  html = schemaPattern.test(html) ? html.replace(schemaPattern, () => jsonLd) : html.replace("</head>", `${jsonLd}\n</head>`);
  return html;
}

async function catalogueMetadata(url: URL, language: PublicLanguage): Promise<PageMetadata> {
  const search = url.searchParams, isArabic = language === "ar";
  const requested = search.get("category");
  const category = requested?.trim() ? canonicalCategory(requested) : undefined;
  const state = category ? await categorySeoState(category) : undefined;
  const intro = categoryIntro(category, language);
  const rawPage = search.get("page");
  const page = Number(rawPage ?? 1) || 1;
  const invalidPage = rawPage !== null && (!/^\d+$/.test(rawPage) || !Number.isSafeInteger(Number(rawPage)) || Number(rawPage) < 1);
  const totalItems = !category && page > 1
    ? await first<{ count: string }>(`SELECT count(*)::text AS count FROM public."Product" WHERE "published"=true`)
      .then(row => row ? Number(row.count) : undefined).catch(() => undefined)
    : undefined;
  const decision = categorySeoDecision({ category, state, page, totalItems, invalidPage,
    filtered: ["q", "space", "light", "placement", "size", "price", "sort"].some(key => Boolean(search.get(key))) });
  const title = intro && category ? `${categoryName(category, language)} ${isArabic ? "في قطر" : "in Qatar"}` : category ? categoryName(category, language) : isArabic ? "تسوق النباتات في قطر" : "Shop Plants in Qatar";
  return { title: title + (page > 1 && Number.isSafeInteger(page) ? ` · ${isArabic ? "صفحة" : "Page"} ${page}` : ""),
    description: intro ?? (isArabic ? "تسوق نباتات QLeaves الداخلية والخارجية ومستلزماتها مع التوصيل داخل قطر." : "Shop QLeaves indoor and outdoor plants and plant care essentials, delivered across Qatar."),
    ...decision, language, translated: true };
}
async function withDeadline<T>(task: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([task, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Page metadata timed out")), 4000); })]); }
  finally { clearTimeout(timer); }
}

/** Mounted only in the deployment entry point. The test can inject a shell without production credentials. */
export function createPageMetadataRouter(loadShell: () => Promise<string>) {
  const router = Router();
  router.get([
    "/",
    "/ar",
    "/about",
    "/services",
    "/privacy",
    "/terms",
    "/shipping-returns",
    "/green-spaces",
    "/shop",
    "/plants/:slug",
    "/green-spaces/:slug"
  ], async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    const isArabicHome = request.path.replace(/\/+$/, "") === "/ar";
    const language: PublicLanguage = isArabicHome ? "ar" : request.query.lang === "ar" ? "ar" : "en";
    let shell: string;
    try { shell = await loadShell(); if (!shell.includes('id="root"') || !shell.includes("</head>")) throw new Error("Invalid built HTML shell"); }
    catch { response.setHeader("Retry-After", "5"); response.status(503).type("text/plain").send("QLeaves is temporarily unavailable. Please try again."); return; }
    const send = (status: number, metadata: PageMetadata) => { response.status(status).type("html").send(renderPageShell(shell, metadata, request.originalUrl)); };
    const missing = () => send(404, { title: language === "ar" ? "الصفحة غير موجودة" : "Page not found", description: language === "ar" ? "الصفحة غير موجودة." : "This QLeaves page does not exist.", language, noIndex: true });
    try {
      const pagePath = isArabicHome ? "/" : request.path === "/" ? "/" : request.path.replace(/\/$/, "");
      const staticPage = publicPageSeo(pagePath, language);
      if (staticPage) {
        const structuredData = pagePath === "/services" ? [{ "@context": "https://schema.org", "@type": "Service", "@id": `${SITE_URL}/services#service`, name: staticPage.title, description: staticPage.description, provider: { "@id": `${SITE_URL}/#organization` }, areaServed: { "@type": "Country", name: "Qatar" }, url: `${SITE_URL}/services` }] : [];
        send(200, { ...staticPage, path: pagePath, language, translated: true, structuredData }); return;
      }
      if (pagePath === "/shop") { send(200, await catalogueMetadata(new URL(request.originalUrl, SITE_URL), language)); return; }
      const slug = request.params.slug;
      if (typeof slug !== "string" || !slug || slug.length > 160) { missing(); return; }
      if (request.path.startsWith("/plants/")) {
        const product = await withDeadline(findProductBySlug(slug, language));
        if (!product) { missing(); return; }
        const name = language === "ar" ? product.nameAr?.trim() || product.name : product.name;
        const description = language === "ar" ? product.descriptionAr?.trim() || product.description : product.description;
        const translated = hasArabicProductCopy(product);
        const productPath = `/plants/${encodeURIComponent(product.slug)}`;
        const productUrl = SITE_URL + localizedPath(productPath, translated ? language : "en");
        const [reviews, settings] = await Promise.all([
          withDeadline(listProductReviews(product.id)).catch(() => undefined),
          product.priceQar > 0 ? optionalOrderingSetting() : Promise.resolve(null),
        ]);
        const orderingEnabled = settings?.orderingEnabled === true;
        const category = findShopCategory(product.category) ? categoryName(product.category, language, product.categoryAr) : undefined;
        const productSchema: Record<string, unknown> = {
          "@context": "https://schema.org", "@type": "Product", "@id": `${SITE_URL}${productPath}#product`, url: productUrl, name, description,
          ...(product.media.length ? { image: [...new Set(product.media.map(media => publicImage(media.url)))] } : {}),
          ...(category ? { category } : {}),
          ...(reviews?.summary.reviewCount ? { aggregateRating: { "@type": "AggregateRating", ratingValue: Number(reviews.summary.averageRating.toFixed(1)), reviewCount: reviews.summary.reviewCount, bestRating: 5, worstRating: 1 }, review: reviews.items.slice(0, 3).map(review => ({ "@type": "Review", author: { "@type": "Person", name: review.customerName }, reviewBody: review.body, datePublished: review.reviewedAt, reviewRating: { "@type": "Rating", ratingValue: review.rating, bestRating: 5, worstRating: 1 } })) } : {}),
          ...(orderingEnabled && product.priceQar > 0 ? { offers: { "@type": "Offer", priceCurrency: "QAR", price: product.priceQar, url: productUrl } } : {}),
        };
        const breadcrumbItems = [
          { name: language === "ar" ? "المتجر" : "Shop", item: SITE_URL + localizedPath("/shop", language) },
          ...(product.categoryParent && findShopCategory(product.categoryParent) ? [{ name: categoryName(product.categoryParent, language), item: `${SITE_URL}${localizedPath(`/shop?category=${encodeURIComponent(product.categoryParent)}`, language)}` }] : []),
          ...(category ? [{ name: category, item: `${SITE_URL}${localizedPath(`/shop?category=${encodeURIComponent(product.category)}`, language)}` }] : []),
          { name, item: productUrl },
        ].map((item, index) => ({ "@type": "ListItem", position: index + 1, ...item }));
        send(200, { title: `${name} ${language === "ar" ? "في قطر" : "in Qatar"}`, description, path: productPath, language, translated, image: product.media[0]?.url ?? undefined, type: "product", structuredData: [productSchema, { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: breadcrumbItems }] });
        return;
      }
      const article = await withDeadline(first<{slug:string;title:string;excerpt:string;language:string;author:string;coverId:string|null;publishedAt:Date|null;kind:string;project:string|null}>('SELECT "slug","title","excerpt","language","author","coverId","publishedAt","kind","project" FROM public."BlogArticle" WHERE "slug"=$1 AND "published"',[slug]));
      if (!article) { missing(); return; }
      const isProject = article.kind === "project";
      const articleLanguage = isProject ? language : article.language === "ar" ? "ar" : "en";
      const projectCopy = isProject && language === "ar" ? projectArabicCopy(article.project) : {};
      const title = projectCopy.title ?? article.title;
      const description = projectCopy.excerpt ?? article.excerpt;
      const articlePath = `/green-spaces/${encodeURIComponent(article.slug)}`;
      const noIndex = article.slug === "test-test";
      send(200, { title, description, path: articlePath, language: articleLanguage, translated: isProject, image: article.coverId ? `/api/v1/blog/images/${encodeURIComponent(article.coverId)}` : undefined, type: "article", noIndex,
        structuredData: noIndex ? [] : [{ "@context": "https://schema.org", "@type": isProject ? "Article" : "BlogPosting", "@id": `${SITE_URL}${articlePath}#article`, headline: title, description, inLanguage: articleLanguage, author: { "@type": "Person", name: article.author }, publisher: { "@id": `${SITE_URL}/#organization` }, mainEntityOfPage: `${SITE_URL}${articlePath}`, ...(article.publishedAt ? { datePublished: article.publishedAt.toISOString() } : {}), ...(article.coverId ? { image: `${SITE_URL}/api/v1/blog/images/${encodeURIComponent(article.coverId)}` } : {}) }] });
    } catch {
      // An outage is not an absent product. The SPA shell still permits existing saved-catalogue recovery.
      response.setHeader("Retry-After", "5");
      send(503, { title: language === "ar" ? "غير متاح مؤقتًا" : "Temporarily unavailable", description: language === "ar" ? "يرجى المحاولة مرة أخرى." : "Please try again shortly.", language });
    }
  });
  return router;
}
