import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const SITE_URL = "https://qleaves.qa";
const SEO_ATTRIBUTE = 'data-qleaves-seo="true"';

/**
 * Render Static Sites cannot rewrite the domain root. Keep the tracked Vite
 * shell canonical-free for the shared SPA/Vercel contract, then add the
 * homepage's static metadata to the Render-only build artifact after Vite.
 */
export function prepareRenderStaticHomepage(html) {
  if (typeof html !== "string" || !/<head\b[^>]*>/i.test(html) || !/<\/head>/i.test(html)) {
    throw new Error("Cannot prepare Render homepage metadata: built HTML has no complete head element");
  }
  if (!/<title>[^<]+<\/title>/i.test(html) || !/application\/ld\+json/i.test(html)) {
    throw new Error("Cannot prepare Render homepage metadata: built HTML is missing its title or shared identity schema");
  }

  // Remove existing versions so the operation is safe to run more than once.
  const clean = html
    .replace(/<link\b(?=[^>]*\brel=["']canonical["'])[^>]*>\s*/gi, "")
    .replace(/<link\b(?=[^>]*\brel=["']alternate["'])(?=[^>]*\bhreflang=)[^>]*>\s*/gi, "")
    .replace(/<meta\b(?=[^>]*\bproperty=["']og:url["'])[^>]*>\s*/gi, "")
    .replace(/<meta\b(?=[^>]*\bproperty=["']og:locale["'])[^>]*>\s*/gi, "");

  const tags = [
    `<meta property="og:url" content="${SITE_URL}/" ${SEO_ATTRIBUTE} />`,
    `<meta property="og:locale" content="en_QA" ${SEO_ATTRIBUTE} />`,
    `<link rel="canonical" href="${SITE_URL}/" ${SEO_ATTRIBUTE} />`,
    `<link rel="alternate" hreflang="en-QA" href="${SITE_URL}/" ${SEO_ATTRIBUTE} />`,
    `<link rel="alternate" hreflang="ar-QA" href="${SITE_URL}/ar" ${SEO_ATTRIBUTE} />`,
    `<link rel="alternate" hreflang="x-default" href="${SITE_URL}/" ${SEO_ATTRIBUTE} />`,
  ].join("\n    ");

  return clean.replace(/<\/head>/i, `${tags}\n  </head>`);
}

async function main() {
  const outputPath = resolve(process.cwd(), "apps/web/dist/index.html");
  const original = await readFile(outputPath, "utf8");
  const updated = prepareRenderStaticHomepage(original);
  await writeFile(outputPath, updated, "utf8");
  console.log("Render static homepage canonical, hreflang and Open Graph URL metadata prepared in apps/web/dist/index.html");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : "Render homepage metadata preparation failed");
    process.exitCode = 1;
  });
}
