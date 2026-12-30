import { forwardRef, useEffect, useRef } from "react";
import { Link, NavLink, useLocation, useNavigate, type LinkProps, type NavLinkProps } from "react-router-dom";
import { isLocalizedPath, localizedPath } from "../../../api/src/lib/public-language";
import { useBrowserLanguageSnapshot, useSiteLanguage } from "./providers";

export const LocalizedLink = forwardRef<HTMLAnchorElement, LinkProps>(function LocalizedLink({ to, ...props }, ref) {
  const { language } = useSiteLanguage();
  return <Link ref={ref} to={typeof to === "string" ? localizedPath(to, language) : to} {...props} />;
});
export const LocalizedNavLink = forwardRef<HTMLAnchorElement, NavLinkProps>(function LocalizedNavLink({ to, ...props }, ref) {
  const { language } = useSiteLanguage();
  return <NavLink ref={ref} to={typeof to === "string" ? localizedPath(to, language) : to} {...props} />;
});

/** Explicit public language URLs win over the old preference. On the first legacy visit only,
 * a stored Arabic preference is upgraded to its explicit URL without creating a history entry. */
export function PublicLanguageSync() {
  const location = useLocation();
  const navigate = useNavigate();
  const { language, setLanguage, browserLanguage, browserManaged } = useSiteLanguage();
  const authoritativeLanguage = browserLanguage ? language : null;
  const browserSnapshot = useBrowserLanguageSnapshot();
  const firstLocation = useRef<string | null>(location.key);
  const initialPreference = useRef(language);
  useEffect(() => {
    const initial = firstLocation.current === location.key;
    // A POP to an earlier entry is not another first visit. The URL owns its language.
    if (!initial) firstLocation.current = null;
    if (!isLocalizedPath(location.pathname)) return;
    const params = new URLSearchParams(location.search);
    const requested = params.get("lang");
    // /ar is an explicit Arabic homepage URL, including when the router is running
    // without a browser-location subscription (for example MemoryRouter and tests).
    const isArabicHome = location.pathname.replace(/\/+$/, "") === "/ar";
    const selected = authoritativeLanguage ?? (isArabicHome ? "ar" : requested === "ar" ? "ar" : requested === "en" ? "en" : initial && initialPreference.current === "ar" ? "ar" : "en");
    const current = location.pathname + location.search + location.hash;
    if (browserManaged) {
      // A pending router commit must not overwrite the real entry during Back/Forward.
      if (authoritativeLanguage === null || browserSnapshot.slice(1) !== current || current !== window.location.pathname + window.location.search + window.location.hash) return;
    } else setLanguage(selected);
    const canonical = localizedPath(current, selected);
    if (canonical !== current) void navigate(canonical, { replace: true, preventScrollReset: true, state: { ...location.state, qleavesPreserveScroll: true } });
  }, [location.key, location.pathname, location.search, location.hash, location.state, navigate, setLanguage, authoritativeLanguage, browserManaged, browserSnapshot]);
  return null;
}
