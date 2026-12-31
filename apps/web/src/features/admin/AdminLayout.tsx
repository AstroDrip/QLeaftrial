import "./admin.css";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate, NavLink, Outlet, useNavigate } from "react-router-dom";
import { useSiteLanguage } from "../../app/providers";
import { adminApi } from "./admin-api";
import { LanguageToggle } from "../../components/LanguageToggle";
import { Seo } from "../../components/Seo";

// Below 720px the sidebar is an off-canvas drawer; while closed it must not be
// reachable by keyboard or assistive technology.
function useCompactLayout(): boolean {
  const query = "(max-width: 720px)";
  const [compact, setCompact] = useState(() => typeof window !== "undefined" && Boolean(window.matchMedia?.(query).matches));
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return;
    const update = () => setCompact(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return compact;
}

export function AdminLayout() {
  const { content, isArabic } = useSiteLanguage();
  const links = [
    { to: "/admin", label: content.admin.dashboard, index: "01", end: true },
    { to: "/admin/orders", label: content.admin.orders, index: "02", end: false },
    { to: "/admin/products", label: content.admin.products, index: "03", end: false },
    { to: "/admin/sales", label: content.admin.sales, index: "04", end: false },
    { to: "/admin/invoices", label: content.admin.invoices, index: "05", end: false },
    { to: "/admin/reviews", label: content.admin.reviews, index: "06", end: false },
    { to: "/admin/blog", label: isArabic ? "مساحات خضراء" : "Green Spaces", index: "07", end: false },
  ] as const;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [navigationOpen, setNavigationOpen] = useState(false);
  const isCompact = useCompactLayout();
  const session = useQuery({
    queryKey: ["admin", "session"],
    queryFn: adminApi.session,
    retry: false,
  });
  const logout = useMutation({
    mutationFn: adminApi.logout,
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ["admin"] });
      navigate("/admin/login", { replace: true });
    },
  });

  useEffect(() => {
    const handleUnauthorized = () => {
      queryClient.removeQueries({ queryKey: ["admin"] });
      navigate("/admin/login", { replace: true });
    };
    window.addEventListener("qleaves:admin-unauthorized", handleUnauthorized);
    return () => window.removeEventListener("qleaves:admin-unauthorized", handleUnauthorized);
  }, [navigate, queryClient]);

  useEffect(() => {
    if (!navigationOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setNavigationOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [navigationOpen]);

  if (session.isPending) {
    return <p className="admin-session-state">{content.admin.checking}</p>;
  }
  if (session.isError) return <Navigate to="/admin/login" replace />;

  function refreshAdminData() {
    queryClient.invalidateQueries({ queryKey: ["admin"] });
    queryClient.invalidateQueries({ queryKey: ["products"] });
    queryClient.invalidateQueries({ queryKey: ["product"] });
    queryClient.invalidateQueries({ queryKey: ["catalog-filters"] });
  }

  return (
    <div className="admin-shell" data-testid="admin-layout" dir={isArabic ? "rtl" : "ltr"} lang={isArabic ? "ar" : "en"}>
      <Seo title={content.nav.admin} description={isArabic ? "إدارة QLeaves." : "QLeaves administration."} path="/admin" noIndex />

      <button
        type="button"
        className={navigationOpen ? "admin-backdrop is-visible" : "admin-backdrop"}
        aria-label="Close admin navigation"
        tabIndex={navigationOpen ? 0 : -1}
        onClick={() => setNavigationOpen(false)}
      />

      <aside
        id="admin-navigation"
        className={navigationOpen ? "admin-sidebar is-open" : "admin-sidebar"}
        inert={isCompact && !navigationOpen}
      >
        <div className="admin-sidebar__head">
          <div>
            <div className="admin-sidebar__brand"><img src="/brand/qleaves-logo-white-life-in-every-leaf.svg" alt="QLeaves — Life In Every Leaf" width={150} height={52} /></div>
            <span>{content.nav.admin}</span>
          </div>
          <button
            type="button"
            className="admin-sidebar__close"
            aria-label="Close navigation"
            onClick={() => setNavigationOpen(false)}
          >
            ×
          </button>
        </div>

        <nav aria-label={content.admin.navigation}>
          {links.map(({ to, label, index, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className="admin-nav-link"
              onClick={() => setNavigationOpen(false)}
            >
              <span className="admin-nav-index">{index}</span>
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="admin-sidebar__footer">
          <button
            type="button"
            className="admin-logout"
            disabled={logout.isPending}
            onClick={() => logout.mutate()}
          >
            {logout.isPending ? "Signing out…" : content.admin.logout}
          </button>
          {logout.isError ? <span role="alert" className="admin-logout-error">{isArabic ? "تعذر تسجيل الخروج. حاول مرة أخرى." : "Could not sign out. Try again."}</span> : null}
        </div>
      </aside>

      <main className="admin-content">
        <header className="admin-topbar">
          <button
            type="button"
            className="admin-icon-button admin-menu-button"
            aria-label={isArabic ? "فتح قائمة الإدارة" : "Open admin navigation"}
            aria-controls="admin-navigation"
            aria-expanded={navigationOpen}
            onClick={() => setNavigationOpen(true)}
          >
            <span aria-hidden="true">☰</span>
          </button>

          <div className="admin-topbar__title">
            <img className="admin-topbar__logo" src="/brand/qleaves-icon-white.png" alt="QLeaves" width={34} height={28} />
            <span>{content.admin.dashboard}</span>
          </div>

          <LanguageToggle />

          <button
            type="button"
            className="admin-icon-button"
            aria-label={isArabic ? "تحديث بيانات الإدارة" : "Refresh admin data"}
            title={isArabic ? "تحديث بيانات الإدارة" : "Refresh admin data"}
            onClick={refreshAdminData}
          >
            <span aria-hidden="true">↻</span>
          </button>
        </header>

        <Outlet />
      </main>
    </div>
  );
}
