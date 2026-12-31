import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { useLocation } from "react-router-dom";
import { LocalizedLink as Link, LocalizedNavLink as NavLink } from "../app/localized-links";
import { LanguageToggle } from "./LanguageToggle";
import { HeaderSearch } from "./HeaderSearch";
import { BagIcon } from "./icons";
import { LeafMenuIcon } from "./LeafMenuIcon";
import { useSiteLanguage, useStoreSettings } from "../app/providers";
import { useCartStore } from "../features/cart/cart-store";
import { prefetchRoute } from "../app/route-modules";
import { ShopMenu } from "./ShopMenu";
import { useShopCategories } from "../features/catalog/use-shop-categories";

// The inline links only fit on wide screens; below this the centred menu takes over.
const MENU_MAX = 960;
// On narrow phones the language switch moves into the menu so the logo, menu button, search and cart all fit.
const COMPACT_MAX = 480;
const CART_GAP = 12;
// The panel starts exactly at the header's bottom edge: its sheet unrolls from there.
const PANEL_OVERLAP = 0;

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => typeof window !== "undefined" && Boolean(window.matchMedia?.(query).matches));
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return;
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}

export function SiteHeader() {
  const { content, isArabic } = useSiteLanguage();
  const settings = useStoreSettings();
  const orderingEnabled = settings.data?.orderingEnabled ?? true;
  const { pathname, search } = useLocation();
  const cartCount = useCartStore((state) => state.items.reduce((sum, item) => sum + item.quantity, 0));
  const menuMode = useMediaQuery(`(max-width: ${MENU_MAX}px)`);
  const compact = useMediaQuery(`(max-width: ${COMPACT_MAX}px)`);
  const [menuOpen, setMenuOpen] = useState(false);
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);
  const header = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const cart = useRef<HTMLAnchorElement>(null);
  const [cartShift, setCartShift] = useState<{ x: number; y: number } | null>(null);

  const t = content.nav;
  const categories = useShopCategories();
  const cartLabel = isArabic ? `السلة، ${cartCount} منتجات` : `Cart, ${cartCount} item${cartCount === 1 ? "" : "s"}`;
  const open = menuOpen && menuMode;

  const closeMenu = useCallback((restoreFocus = false) => {
    setMenuOpen(false);
    setExpandedCategory(null);
    if (restoreFocus) menuButton.current?.focus({ preventScroll: true });
  }, []);

  const menuSearch = new URLSearchParams(search);
  menuSearch.delete("lang");
  const navigationSearch = menuSearch.toString();
  useEffect(() => { closeMenu(); }, [pathname, navigationSearch, closeMenu]);
  useEffect(() => { if (!menuMode) closeMenu(); }, [menuMode, closeMenu]);
  useLayoutEffect(() => {
    if (open) panel.current?.querySelector<HTMLElement>("a")?.focus({ preventScroll: true });
  }, [open]);

  // The one cart button glides from the header to just under the opened menu, centred beneath it, and back.
  // The target is measured from the real layout (the cart's resting box and the panel's height), never guessed.
  useLayoutEffect(() => {
    if (!open) { setCartShift(null); return; }
    let frame = 0;
    const place = () => {
      const bar = header.current;
      const link = cart.current;
      const sheet = panel.current;
      if (!bar || !link || !sheet) return;
      // offsetLeft/offsetTop ignore the transform, so these are always the cart's resting place in the header.
      const barBox = bar.getBoundingClientRect();
      const homeLeft = barBox.left + link.offsetLeft;
      const homeTop = barBox.top + link.offsetTop;
      const sheetBottom = barBox.bottom - PANEL_OVERLAP + sheet.offsetHeight;
      const viewport = document.documentElement.clientWidth;
      const next = {
        x: Math.round(viewport / 2 - (homeLeft + link.offsetWidth / 2)),
        y: Math.round(sheetBottom + CART_GAP - homeTop),
      };
      setCartShift(current => current?.x === next.x && current.y === next.y ? current : next);
    };
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; place(); });
    };
    place();
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    if (panel.current) observer?.observe(panel.current);
    if (header.current) observer?.observe(header.current);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      observer?.disconnect();
    };
  }, [open, compact, isArabic, expandedCategory]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (header.current?.contains(target) && (panel.current?.contains(target) || menuButton.current?.contains(target) || cart.current?.contains(target))) return;
      closeMenu();
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") closeMenu(true); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open, closeMenu]);

  function toggleMenu() {
    if (open) { closeMenu(); return; }
    setMenuOpen(true);
  }

  return (
    <header
      ref={header}
      className={`site-header${open ? " site-header--menu-open" : ""}`}
      data-testid="site-header"
      style={cartShift ? ({ "--cart-dx": `${cartShift.x}px`, "--cart-dy": `${cartShift.y}px` } as CSSProperties) : undefined}
    >
      <div className="container site-header__inner">
        {/* On phones and tablets the leaf menu comes first, then the logo (it is hidden on wide screens, where
            the inline links take over), so keyboard order matches what is on screen. */}
        <button
          ref={menuButton}
          type="button"
          className={`site-header__menu icon-button${open ? " is-open" : ""}`}
          aria-label={open ? t.closeMenu : t.openMenu}
          aria-expanded={open}
          aria-controls="site-menu"
          onClick={toggleMenu}
        >
          <LeafMenuIcon open={open} />
        </button>
        <Link to="/" className="site-header__brand" aria-label="QLeaves home" lang="en" dir="ltr">
          {/* The brand kit's own artwork, never retyped: the full logo, reversed for the dark header. */}
          <span className="site-header__logo" role="img" aria-label={content.brand}>
            <img className="site-header__logo-full" src="/brand/qleaves-logo-white-life-in-every-leaf.svg" alt="" aria-hidden="true" width={140} height={49} />
          </span>
        </Link>
        <nav aria-label={content.aria.primaryNavigation} className="site-header__nav" data-testid="primary-nav">
          <ShopMenu label={t.shop} categories={categories} />
          <NavLink to="/green-spaces" className="nav-link">{isArabic ? "مساحات خضراء" : "Green Spaces"}</NavLink>
          <NavLink to="/services" className="nav-link">{isArabic ? "خدماتنا" : "Services"}</NavLink>
          <NavLink to="/about" className="nav-link" onMouseEnter={() => prefetchRoute("/about")} onFocus={() => prefetchRoute("/about")}>{t.about}</NavLink>
        </nav>
        <div className="site-header__actions">
          <HeaderSearch />
          {!compact ? <LanguageToggle /> : null}
          {/* The cart button is the way to the cart, so it is not shown on the cart page itself. */}
          {orderingEnabled && pathname !== "/cart" ? (
            <Link ref={cart} to="/cart" className="icon-button site-header__cart" aria-label={cartLabel} onMouseEnter={() => prefetchRoute("/cart")}>
              <BagIcon />
              {cartCount > 0 ? <span className="icon-button__badge" aria-hidden="true">{cartCount > 99 ? "99+" : cartCount}</span> : null}
            </Link>
          ) : null}
        </div>
      </div>

      <nav
        ref={panel}
        id="site-menu"
        className="site-menu"
        aria-label={t.menu}
        aria-hidden={open ? undefined : true}
        inert={!open}
        data-open={open ? "true" : "false"}
      >
        <div className="site-menu__scroll">
        <ul>
          <li><NavLink to="/" end className="site-menu__link" onMouseEnter={() => prefetchRoute("/")}>{t.home}</NavLink></li>
          <li>
            <NavLink to="/shop" end className="site-menu__link" onMouseEnter={() => prefetchRoute("/shop")}>{t.shop}</NavLink>
            {categories.length ? (
              <ul className="site-menu__sub" aria-label={isArabic ? "فئات المتجر" : "Shop categories"}>
                {categories.filter((category) => !category.parent || !categories.some((entry) => entry.category === category.parent)).map((category) => {
                  const children = categories.filter((entry) => entry.parent === category.category);
                  const expanded = expandedCategory === category.category;
                  const childId = `site-menu-children-${category.category}`;
                  return <li key={category.category} className="category-parent">
                    <div className="site-menu__category-row">
                      <Link to={category.to} className="site-menu__sublink" onClick={() => closeMenu()}>
                        <span>{category.label}</span>
                        <span className="site-menu__subcount">{category.count || (isArabic ? "قريبًا" : "Soon")}</span>
                      </Link>
                      {children.length ? <button type="button" className="site-menu__expand" aria-expanded={expanded} aria-controls={childId} aria-label={isArabic ? `${expanded ? "طي" : "توسيع"} ${category.label}` : `${expanded ? "Collapse" : "Expand"} ${category.label}`} onClick={() => setExpandedCategory((current) => current === category.category ? null : category.category)}>
                        <svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true"><path d="m5 7 5 5 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                      </button> : null}
                    </div>
                    {children.length ? <div id={childId} className="site-menu__child-slide" data-expanded={expanded} inert={!expanded} aria-hidden={!expanded}><div className="site-menu__child-clip"><ul className="site-menu__children">
                      {children.map((child) => <li key={child.category}>
                        <Link to={child.to} className="site-menu__sublink" onClick={() => closeMenu()}>
                          <span>{child.label}</span><span className="site-menu__subcount">{child.count || (isArabic ? "قريبًا" : "Soon")}</span>
                        </Link>
                      </li>)}
                    </ul></div></div> : null}
                  </li>;
                })}
              </ul>
            ) : null}
          </li>
          <li><NavLink to="/green-spaces" className="site-menu__link">{isArabic ? "مساحات خضراء" : "Green Spaces"}</NavLink></li>
          <li><NavLink to="/services" className="site-menu__link">{isArabic ? "خدماتنا" : "Services"}</NavLink></li>
          <li><NavLink to="/about" className="site-menu__link" onMouseEnter={() => prefetchRoute("/about")}>{t.about}</NavLink></li>
        </ul>
        {compact ? (
          <div className="site-menu__language">
            <span>{t.language}</span>
            <LanguageToggle />
          </div>
        ) : null}
        </div>
      </nav>
    </header>
  );
}
