import { useEffect, useRef, type ReactNode } from "react";
import { Outlet } from "react-router-dom";
import { PublicLanguageSync } from "../app/localized-links";
import { useSiteLanguage } from "../app/providers";
import { prefetchLikelyRoutes } from "../app/route-modules";
import { FloatingCartBar } from "../features/cart/FloatingCartBar";
import { FloatingWhatsApp } from "./FloatingWhatsApp";
import { PendingOrderNotice } from "../features/checkout/PendingOrderNotice";
import { Footer } from "./Footer";
import { SkipLink } from "./SkipLink";
import { SiteHeader } from "./SiteHeader";
import { StorefrontScrollRestoration } from "./StorefrontScrollRestoration";

export function Layout({ children }: { children?: ReactNode }) {
  const { isArabic } = useSiteLanguage();
  const footer = useRef<HTMLElement>(null);

  useEffect(prefetchLikelyRoutes, []);

  return (
    <div className="page-root">
      <PublicLanguageSync />
      <StorefrontScrollRestoration />
      <SkipLink />
      <SiteHeader />
      <main id="main-content" className="main-content" dir={isArabic ? "rtl" : "ltr"} lang={isArabic ? "ar" : "en"}>
        <PendingOrderNotice isArabic={isArabic} />
        {children ?? <Outlet />}
      </main>
      <FloatingCartBar footer={footer} />
      <FloatingWhatsApp footer={footer} />
      <Footer ref={footer} />
    </div>
  );
}
