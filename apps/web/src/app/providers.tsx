import { createContext, useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { localeContent, type SiteLanguage } from "../content/locales";
import { isLocalizedPath } from "../../../api/src/lib/public-language";

import type { BrowserLanguageLocation } from "./browser-language-location";
import { ApiClientError } from "../lib/api-error";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      // Retry temporary 5xx and network failures with backoff; do not retry 4xx errors
      retry: (failureCount, error) => {
        if (failureCount >= 2) return false;
        if (error instanceof ApiClientError && error.status && error.status >= 400 && error.status < 500) {
          return false;
        }
        return true;
      },
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 4000),
      refetchOnWindowFocus: false,
    },
  },
});

const defaultLanguage: SiteLanguage = "en";

const LanguageContext = createContext<{
  language: SiteLanguage;
  isArabic: boolean;
  content: typeof localeContent.en | typeof localeContent.ar;
  setLanguage: (language: SiteLanguage) => void;
  browserLanguage: boolean;
  browserManaged: boolean;
}>({
  language: defaultLanguage,
  isArabic: false,
  content: localeContent.en,
  setLanguage: () => undefined,
  browserLanguage: false,
  browserManaged: false,
});

const BrowserLocationContext = createContext("");
export function useBrowserLanguageSnapshot() { return useContext(BrowserLocationContext); }

export function useSiteLanguage() {
  return useContext(LanguageContext);
}

export function useSiteContent() {
  const { language } = useSiteLanguage();
  return localeContent[language];
}

export interface StoreSettings {
  fawran?: { name: string; identifier: string };
  orderingEnabled: boolean;
  commercialRegistration: string | null;
  ecommerceLicense: string | null;
  businessAddress: string | null;
  supportEmail: string | null;
  supportPhone: string | null;
}

export function useStoreSettings() {
  return useQuery({
    queryKey: ["storefront-settings"],
    queryFn: async (): Promise<StoreSettings> => {
      // Customers read the CDN-cached copy; inside admin the shop owner reads the live record, so a change
      // they just saved never appears to revert after a reload.
      const inAdmin = typeof window !== "undefined" && /^\/admin(\/(?!login)|$)/.test(window.location.pathname);
      const response = await fetch(inAdmin ? "/api/v1/admin/storefront-settings" : "/api/v1/storefront/settings");
      if (!response.ok) throw new Error(`Could not load storefront settings (${response.status})`);
      return response.json() as Promise<StoreSettings>;
    },
    staleTime: 30_000,
    refetchInterval: 30_000,
  });
}

const emptyLocation = () => "";
const noLocationSubscription = () => () => {};

export function Providers({ children, client = queryClient, browserLocation }: { children: ReactNode; client?: QueryClient; browserLocation?: BrowserLanguageLocation }) {
  const [preference, setLanguage] = useState<SiteLanguage>(() => {
    const pathname = typeof window !== "undefined" ? window.location.pathname.replace(/\/+$/, "") || "/" : "/";
    if (pathname === "/ar") return "ar";
    const explicit = typeof window !== "undefined" && isLocalizedPath(pathname) ? new URLSearchParams(window.location.search).get("lang") : null;
    if (explicit === "ar" || explicit === "en") return explicit;
    let stored: string | null = null;
    try { if (typeof window !== "undefined") stored = window.localStorage.getItem("qleaves-language"); } catch { /* Private browsing can deny storage. */ }
    return stored === "ar" ? "ar" : defaultLanguage;
  });
  const snapshot = useSyncExternalStore(browserLocation?.subscribe ?? noLocationSubscription, browserLocation?.getSnapshot ?? emptyLocation, emptyLocation);
  const url = snapshot ? new URL(snapshot.slice(1), "https://qleaves.qa") : null;
  const browserManaged = Boolean(browserLocation);
  const browserLanguage = Boolean(url && isLocalizedPath(url.pathname));
  const requested = url?.searchParams.get("lang");
  const isArabicHome = url?.pathname.replace(/\/+$/, "") === "/ar";
  // Once a real browser history entry is selected, its URL wins, not a competing state update.
  // /ar is an explicit Arabic homepage URL even though it has no ?lang=ar query parameter.
  const language: SiteLanguage = browserLanguage
    ? isArabicHome ? "ar" : requested === "ar" ? "ar" : requested === "en" ? "en" : snapshot[0] === "1" ? preference : "en"
    : preference;
  const isArabic = language === "ar";

  useLayoutEffect(() => {
    setLanguage(language);
    if (typeof window !== "undefined") {
      try { window.localStorage.setItem("qleaves-language", language); } catch { /* Language still works without storage. */ }
    }

    const root = document.documentElement;
    root.lang = language;
    root.dir = isArabic ? "rtl" : "ltr";
    document.body.dir = isArabic ? "rtl" : "ltr";
    document.body.dataset.locale = language;
  }, [language, isArabic]);

  const value = useMemo(
    () => ({ language, isArabic, content: localeContent[language], setLanguage, browserLanguage, browserManaged }),
    [language, isArabic, browserLanguage, browserManaged],
  );

  return (
    <BrowserLocationContext.Provider value={snapshot}>
      <LanguageContext.Provider value={value}>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </LanguageContext.Provider>
    </BrowserLocationContext.Provider>
  );
}
