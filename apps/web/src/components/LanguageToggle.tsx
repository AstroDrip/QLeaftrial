import { useSiteContent, useSiteLanguage } from "../app/providers";
import "./LanguageToggle.css";
import { useLocation, useNavigate } from "react-router-dom";
import { isLocalizedPath, localizedPath } from "../../../api/src/lib/public-language";

export function LanguageToggle() {
  const { setLanguage, isArabic } = useSiteLanguage();
  const content = useSiteContent();
  const location = useLocation();
  const navigate = useNavigate();
  function changeLanguage(language: "ar" | "en") {
    setLanguage(language);
    if (isLocalizedPath(location.pathname)) {
      void navigate(localizedPath(location.pathname + location.search + location.hash, language), { preventScrollReset: true, state: { ...location.state, qleavesPreserveScroll: true } });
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
