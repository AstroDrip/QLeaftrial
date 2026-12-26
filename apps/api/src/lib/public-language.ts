export type PublicLanguage = "en" | "ar";
export const SITE_URL = "https://qleaves.qa";
export const LOCALIZED_PAGES = ["/", "/shop", "/about", "/services", "/green-spaces", "/privacy", "/terms", "/shipping-returns"] as const;
export function isLocalizedPath(pathname: string): boolean {
  return (LOCALIZED_PAGES as readonly string[]).includes(pathname) || /^\/plants\/[^/]+$/.test(pathname);
}
export function localizedPath(path: string, language: PublicLanguage): string {
  if (!path.startsWith("/") || path.startsWith("//")) return path;
  const url = new URL(path, SITE_URL);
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
