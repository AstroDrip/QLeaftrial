import { rows } from "../../lib/db-query.js";
import { categoryDescendantSlugs, CATEGORY_TREE } from "../../lib/category-hierarchy.js";

import { SITE_URL, LOCALIZED_PAGES as STABLE_PAGES, localizedPath, hasArabicProductCopy } from "../../lib/public-language.js";

function xmlEscape(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function entry(path: string, updatedAt?: Date, translated = false): string {
  const alternatives = translated ? ([ ["en-QA", "en"], ["ar-QA", "ar"], ["x-default", "en"] ] as const).map(([code, locale]) => `<xhtml:link rel="alternate" hreflang="${code}" href="${xmlEscape(SITE_URL + localizedPath(path, locale))}"/>`).join("") : "";
  return `  <url><loc>${xmlEscape(`${SITE_URL}${path}`)}</loc>${updatedAt ? `<lastmod>${updatedAt.toISOString()}</lastmod>` : ""}${alternatives}</url>`;
}
function entries(path: string, updatedAt?: Date, translated = false): string[] {
  return [entry(path, updatedAt, translated), ...(translated ? [entry(localizedPath(path, "ar"), updatedAt, true)] : [])];
}

export async function buildSitemap(): Promise<string> {
  const [products, articles, categoryRows] = await Promise.all([
    rows<{slug:string;nameAr:string|null;descriptionAr:string|null;updatedAt:Date;categorySlugs:string[]}>(`SELECT p."slug",p."nameAr",p."descriptionAr",p."updatedAt",ARRAY(SELECT c."slug" FROM public."ProductCategory" pc JOIN public."Category" c ON c."id"=pc."categoryId" WHERE pc."productId"=p."id") AS "categorySlugs" FROM public."Product" p WHERE p."published" ORDER BY p."slug"`),
    rows<{slug:string;updatedAt:Date;kind:string}>('SELECT "slug","updatedAt","kind" FROM public."BlogArticle" WHERE "published" AND "slug"<>$1 ORDER BY "slug"', ["test-test"]),
    rows<{slug:string;parentSlug:string|null}>('SELECT c."slug",parent."slug" AS "parentSlug" FROM public."Category" c LEFT JOIN public."Category" parent ON parent."id"=c."parentId" WHERE c."isActive"=true'),
  ]);
  const activeCategories = new Set(categoryRows.map(category => category.slug));
  let removedInactiveDescendant = true;
  while (removedInactiveDescendant) {
    removedInactiveDescendant = false;
    for (const category of categoryRows) if (activeCategories.has(category.slug) && category.parentSlug && !activeCategories.has(category.parentSlug)) {
      activeCategories.delete(category.slug); removedInactiveDescendant = true;
    }
  }
  const populated = new Set(products.flatMap(product => product.categorySlugs.filter(slug => activeCategories.has(slug))));
  const collections = CATEGORY_TREE.filter(category => activeCategories.has(category.slug) && categoryDescendantSlugs(category.slug).some(slug => populated.has(slug)));
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...STABLE_PAGES.flatMap(path => entries(path, undefined, true)),
    ...collections.flatMap(category => entries(`/shop?category=${encodeURIComponent(category.slug)}`, undefined, true)),
    ...products.flatMap(product => entries(`/plants/${product.slug}`, product.updatedAt, hasArabicProductCopy(product))),
    ...articles.flatMap(article => entries(`/green-spaces/${article.slug}`, article.updatedAt, article.kind === "project")),
    "</urlset>", "",
  ].join("\n");
}
