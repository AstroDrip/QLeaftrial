import { prisma } from "../../lib/prisma.js";
import { isAssignableCategory, CATEGORY_TREE } from "../../lib/category-hierarchy.js";

const SITE_URL = "https://qleaves.qa";
const STABLE_PAGES = ["/", "/shop", "/about", "/services", "/blog", "/privacy", "/terms", "/shipping-returns"];

function xmlEscape(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function entry(path: string, updatedAt?: Date): string {
  return `  <url><loc>${xmlEscape(`${SITE_URL}${path}`)}</loc>${updatedAt ? `<lastmod>${updatedAt.toISOString()}</lastmod>` : ""}</url>`;
}

export async function buildSitemap(): Promise<string> {
  const [products, articles] = await Promise.all([
    prisma.product.findMany({ where: { published: true }, select: { slug: true, updatedAt: true, categories: { select: { category: { select: { slug: true } } } } }, orderBy: { slug: "asc" } }),
    prisma.blogArticle.findMany({ where: { published: true }, select: { slug: true, updatedAt: true }, orderBy: { slug: "asc" } }),
  ]);
  const populated = new Set(products.flatMap(product => product.categories.map(link => link.category.slug)));
  const collections = CATEGORY_TREE.filter(category => isAssignableCategory(category.slug) && populated.has(category.slug));
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...STABLE_PAGES.map(path => entry(path)),
    ...collections.map(category => entry(`/shop?category=${encodeURIComponent(category.slug)}`)),
    ...products.map(product => entry(`/plants/${product.slug}`, product.updatedAt)),
    ...articles.map(article => entry(`/blog/${article.slug}`, article.updatedAt)),
    "</urlset>", "",
  ].join("\n");
}
