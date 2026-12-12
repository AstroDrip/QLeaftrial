import { useEffect } from "react";
import { useSiteLanguage } from "../app/providers";

import { SITE_URL, isLocalizedPath, localizedPath } from "../../../api/src/lib/public-language";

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

export function Seo({ title, description, path, image = "/brand/qleaves-share.png", noIndex = false, structuredData, pageLanguage, translated = true }: {
  title: string;
  description: string;
  path: string;
  image?: string;
  noIndex?: boolean;
  structuredData?: StructuredData;
  pageLanguage?: "en" | "ar";
  translated?: boolean;
}) {
  const { language } = useSiteLanguage();
  const schema = structuredData ? (Array.isArray(structuredData) ? structuredData : [structuredData]) : [];
  const ogType = schema.some(item => item["@type"] === "Product") ? "product" : schema.some(item => item["@type"] === "BlogPosting") ? "article" : "website";
  const jsonLd = structuredData ? JSON.stringify(structuredData) : undefined;
  useEffect(() => {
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
    // The default share image dimensions must not describe every product/article photograph.
    for (const [property, value] of [["og:image:width", "1200"], ["og:image:height", "630"]]) {
      if (image === "/brand/qleaves-share.png") upsertMeta(`meta[property="${property}"]`, { property, content: value });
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

    document.head.querySelectorAll('script[data-qleaves-seo][type="application/ld+json"]').forEach((node) => node.remove());
    if (jsonLd) {
      const script = document.createElement("script");
      script.type = "application/ld+json";
      script.dataset.qleavesSeo = "true";
      script.textContent = jsonLd;
      document.head.appendChild(script);
    }
  }, [description, image, language, noIndex, path, jsonLd, ogType, title, pageLanguage, translated]);
  return null;
}

// Keep this identity consistent with the initial HTML. A physical shop address is not assumed.
export const qleavesStructuredData = [
  { "@context": "https://schema.org", "@type": "Organization", "@id": `${SITE_URL}/#organization`, name: "QLeaves", url: SITE_URL, logo: `${SITE_URL}/brand/qleaves-logo.png`, foundingDate: "2018", sameAs: ["https://www.instagram.com/qleaves.qa"], telephone: "+97477551056", areaServed: { "@type": "Country", name: "Qatar" } },
  { "@context": "https://schema.org", "@type": "WebSite", "@id": `${SITE_URL}/#website`, name: "QLeaves", url: SITE_URL, publisher: { "@id": `${SITE_URL}/#organization` } },
];
