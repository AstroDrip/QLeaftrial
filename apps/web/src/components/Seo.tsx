import { useLayoutEffect } from "react";
import { useSiteLanguage } from "../app/providers";

import { SITE_URL, isLocalizedPath, localizedPath } from "../../../api/src/lib/public-language";
import { qleavesStructuredData, serializeSchemaGraph } from "../../../api/src/lib/seo-structured-data";

type StructuredData = Record<string, unknown> | Record<string, unknown>[];

function upsertMeta(selector: string, attributes: Record<string, string>) {
  let element = document.head.querySelector<HTMLMetaElement>(selector);
  if (!element) {
    element = document.createElement("meta");
    element.dataset.qleavesSeo = "true";
    document.head.appendChild(element);
  }
  Object.entries(attributes).forEach(([key, value]) => element!.setAttribute(key, value));
}

let activeOwner: symbol | undefined;

function resetRouteHead() {
  const path = window.location.pathname;
  const params = new URLSearchParams(window.location.search);
  const url = new URL(path, SITE_URL);
  if (path === "/shop" && params.has("category")) url.searchParams.set("category", params.get("category")!);
  if (isLocalizedPath(path) && params.get("lang") === "ar") url.searchParams.set("lang", "ar");
  const description = "QLeaves is an online plant store in Qatar.";
  document.title = "QLeaves";
  upsertMeta('meta[name="description"]', { name: "description", content: description });
  upsertMeta('meta[name="robots"]', { name: "robots", content: "index, follow" });
  for (const [property, content] of Object.entries({
    "og:title": "QLeaves", "og:description": description, "og:type": "website", "og:url": url.href,
    "og:image": SITE_URL + "/brand/qleaves-share-life-in-every-leaf.svg", "og:image:width": "1200", "og:image:height": "630",
    "og:locale": params.get("lang") === "ar" ? "ar_QA" : "en_QA",
    "twitter:card": "summary_large_image", "twitter:title": "QLeaves", "twitter:description": description, "twitter:image": SITE_URL + "/brand/qleaves-share-life-in-every-leaf.svg", "twitter:url": url.href,
  })) upsertMeta('meta[property="' + property + '"]', { property, content });
  document.head.querySelectorAll('link[data-qleaves-seo][rel="alternate"][hreflang]').forEach(node => node.remove());
  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonical) { canonical = document.createElement("link"); canonical.rel = "canonical"; canonical.dataset.qleavesSeo = "true"; document.head.appendChild(canonical); }
  canonical.href = url.href;
  const script = document.head.querySelector<HTMLScriptElement>('script[data-qleaves-seo][type="application/ld+json"]');
  if (script) { document.head.querySelector('meta[name="qleaves-server-route"]')?.remove(); script.textContent = serializeSchemaGraph([]); }
}

export function Seo({ title, description, path, image = "/brand/qleaves-share-life-in-every-leaf.svg", noIndex = false, structuredData, pageLanguage, translated = true, preserveInitial = false }: {
  title: string;
  description: string;
  path: string;
  image?: string;
  noIndex?: boolean;
  structuredData?: StructuredData;
  pageLanguage?: "en" | "ar";
  translated?: boolean;
  preserveInitial?: boolean;
}) {
  const { language } = useSiteLanguage();
  const schema = structuredData ? (Array.isArray(structuredData) ? structuredData : [structuredData]) : [];
  const ogType = schema.some(item => item["@type"] === "Product") ? "product" : schema.some(item => item["@type"] === "BlogPosting") ? "article" : "website";
  const jsonLd = serializeSchemaGraph(structuredData ? (Array.isArray(structuredData) ? structuredData : [structuredData]) : []);
  useLayoutEffect(() => {
    const owner = Symbol("seo");
    activeOwner = owner;
    const cleanup = () => {
      queueMicrotask(() => {
        if (activeOwner !== owner) return;
        activeOwner = undefined;
        resetRouteHead();
      });
    };
    if (preserveInitial && document.head.querySelector('meta[name="qleaves-server-route"]')?.getAttribute("content") === window.location.pathname + window.location.search) return cleanup;
    const localizable = isLocalizedPath(new URL(path, SITE_URL).pathname);
    const canonicalUrl = new URL(localizable ? localizedPath(path, translated ? language : "en") : path, SITE_URL).toString();
    document.head.querySelectorAll('link[data-qleaves-seo][rel="alternate"][hreflang]').forEach(node => node.remove());
    if (localizable && translated && !noIndex) {
      for (const [code, locale] of [["en-QA", "en"], ["ar-QA", "ar"], ["x-default", "en"]] as const) {
        const link = document.createElement("link");
        link.rel = "alternate"; link.hreflang = code; link.href = new URL(localizedPath(path, locale), SITE_URL).toString();
        link.dataset.qleavesSeo = "true"; document.head.appendChild(link);
      }
    }
    const imageUrl = new URL(image, SITE_URL).toString();
    document.title = title === "QLeaves" ? title : `${title} | QLeaves`;
    upsertMeta('meta[name="description"]', { name: "description", content: description });
    upsertMeta('meta[name="robots"]', { name: "robots", content: noIndex ? "noindex, follow" : "index, follow" });
    upsertMeta('meta[property="og:title"]', { property: "og:title", content: document.title });
    upsertMeta('meta[property="og:description"]', { property: "og:description", content: description });
    upsertMeta('meta[property="og:type"]', { property: "og:type", content: ogType });
    upsertMeta('meta[property="og:url"]', { property: "og:url", content: canonicalUrl });
    upsertMeta('meta[property="og:image"]', { property: "og:image", content: imageUrl });
    upsertMeta('meta[property="og:locale"]', { property: "og:locale", content: (pageLanguage ?? language) === "ar" ? "ar_QA" : "en_QA" });
    upsertMeta('meta[name="twitter:card"]', { name: "twitter:card", content: "summary_large_image" });
    upsertMeta('meta[name="twitter:title"]', { name: "twitter:title", content: document.title });
    upsertMeta('meta[name="twitter:description"]', { name: "twitter:description", content: description });
    upsertMeta('meta[name="twitter:image"]', { name: "twitter:image", content: imageUrl });
    upsertMeta('meta[name="twitter:url"]', { name: "twitter:url", content: canonicalUrl });
    // The default share image dimensions must not describe every product/article photograph.
    for (const [property, value] of [["og:image:width", "1200"], ["og:image:height", "630"]]) {
      if (image === "/brand/qleaves-share-life-in-every-leaf.svg") upsertMeta(`meta[property="${property}"]`, { property, content: value });
      else document.head.querySelector(`meta[property="${property}"]`)?.remove();
    }

    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      canonical.dataset.qleavesSeo = "true";
      document.head.appendChild(canonical);
    }
    canonical.href = canonicalUrl;

    let script = document.head.querySelector<HTMLScriptElement>('script[data-qleaves-seo][type="application/ld+json"]');
    if (!script) { script = document.createElement("script"); script.type = "application/ld+json"; script.dataset.qleavesSeo = "true"; document.head.appendChild(script); }
    document.head.querySelectorAll('script[data-qleaves-seo][type="application/ld+json"]').forEach((node) => { if (node !== script) node.remove(); });
    document.head.querySelector('meta[name="qleaves-server-route"]')?.remove();
    script.textContent = jsonLd;
    return cleanup;
  }, [description, image, language, noIndex, path, jsonLd, ogType, title, pageLanguage, translated, preserveInitial]);
  return null;
}

// Shared with the server renderer so identity stays present before and after hydration.
export { qleavesStructuredData };
