export type PublicLanguage = "en" | "ar";
export const SITE_URL = "https://qleaves.qa";
export const LOCALIZED_PAGES = ["/", "/shop", "/about", "/services", "/green-spaces", "/privacy", "/terms", "/shipping-returns"] as const;
export function isLocalizedPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, "") || "/";
  return normalized === "/ar" || (LOCALIZED_PAGES as readonly string[]).includes(normalized) || /^\/plants\/[^/]+$/.test(normalized) || /^\/green-spaces\/[^/]+$/.test(normalized);
}
export function localizedPath(path: string, language: PublicLanguage): string {
  if (!path.startsWith("/") || path.startsWith("//")) return path;
  const url = new URL(path, SITE_URL);
  const normalizedPath = url.pathname.replace(/\/+$/, "") || "/";

  // Render cannot rewrite the domain root. The Arabic homepage therefore has its own
  // server-rendered path; the historic /?lang=ar form is normalized to /ar by the SPA.
  if (normalizedPath === "/" || normalizedPath === "/ar") {
    const target = language === "ar" ? "/ar" : "/";
    if (url.pathname === target && !url.searchParams.has("lang")) return path;
    url.pathname = target;
    if (url.searchParams.has("lang")) url.searchParams.delete("lang");
    return url.pathname + url.search + url.hash;
  }

  if (!isLocalizedPath(url.pathname)) return path;
  // Keep existing query spelling/order (including old percent-encoded links) when no language change is needed.
  if (language === "en" && !url.searchParams.has("lang")) return path;
  if (language === "ar" && url.searchParams.getAll("lang").length === 1 && url.searchParams.get("lang") === "ar") return path;
  if (language === "ar") url.searchParams.set("lang", "ar"); else url.searchParams.delete("lang");
  return url.pathname + url.search + url.hash;
}
export function hasArabicProductCopy(product: { nameAr?: string | null; descriptionAr?: string | null }): boolean {
  return Boolean(product.nameAr?.trim() && product.descriptionAr?.trim());
}
