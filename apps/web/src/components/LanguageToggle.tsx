import { useSiteContent, useSiteLanguage } from "../app/providers";
import "./LanguageToggle.css";
import { useLocation, useNavigate } from "react-router-dom";
import { isLocalizedPath, localizedPath } from "../../../api/src/lib/public-language";

export function LanguageToggle() {
  const { setLanguage, isArabic, browserManaged } = useSiteLanguage();
  const content = useSiteContent();
  const location = useLocation();
  const navigate = useNavigate();
  function changeLanguage(language: "ar" | "en") {
    const current = browserManaged ? window.location.pathname + window.location.search + window.location.hash : location.pathname + location.search + location.hash;
    const publicRoute = isLocalizedPath(browserManaged ? window.location.pathname : location.pathname);
    if (!browserManaged || !publicRoute) setLanguage(language);
    if (publicRoute) {
      void navigate(localizedPath(current, language), { replace: false, preventScrollReset: true, state: { ...location.state, qleavesPreserveScroll: true } });
    }
  }

  return (
    <label className="language-rocker language-rocker--small" data-testid="language-toggle">
      <input
        type="checkbox"
        checked={isArabic}
        aria-label={content.aria.languageToggle}
        onChange={(event) => changeLanguage(event.currentTarget.checked ? "ar" : "en")}
      />
      <span className="language-rocker__left" aria-hidden="true">AR</span>
      <span className="language-rocker__right" aria-hidden="true">EN</span>
    </label>
  );
}
