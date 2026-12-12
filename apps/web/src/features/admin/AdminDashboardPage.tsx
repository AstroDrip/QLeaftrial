import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useStoreSettings, type StoreSettings } from "../../app/providers";
import { useSiteLanguage } from "../../app/providers";
import { adminApi } from "./admin-api";
import { SheetSyncPanel } from "./SheetSyncPanel";

export function AdminDashboardPage() {
  const { content, isArabic } = useSiteLanguage();
  const t = isArabic
    ? { ordersToday: "طلبات اليوم", pendingOrders: "طلبات قيد الانتظار", confirmedOrders: "طلبات مؤكدة", pending: "مدفوعات معلقة", loading: "جارٍ تحميل لوحة التحكم…", loadError: "تعذر تحميل لوحة التحكم.", orderingTitle: "الطلب من المتجر", orderingBody: "أوقف الطلبات لإخفاء الأسعار وأزرار السلة من المتجر.", settingsLoading: "جارٍ تحميل إعدادات المتجر…", settingsError: "تعذر تحميل إعدادات المتجر.", orderingError: "تعذر تحديث حالة الطلبات.", enabled: "الطلبات مفعّلة", disabled: "الطلبات متوقفة", businessTitle: "بيانات النشاط والتوصيل", businessBody: "أدخل بيانات النشاط التجاري الموثقة التي تظهر للعملاء في صفحة «من نحن» وعلى الفواتير.", gatewayNote: "اختيار رابط الدفع ليس ربطًا ببوابة دفع. اربط مزود دفع مرخصًا في قطر وتحقق منه قبل الإطلاق.", businessError: "تعذر حفظ بيانات النشاط.", cr: "رقم السجل التجاري", license: "رقم ترخيص التجارة الإلكترونية", address: "العنوان المسجل", email: "بريد خدمة العملاء", phone: "هاتف خدمة العملاء في قطر", saving: "جارٍ الحفظ…", save: "حفظ بيانات النشاط" }
    : { ordersToday: "Orders today", pendingOrders: "Pending orders", confirmedOrders: "Confirmed orders", pending: "Pending payouts", loading: "Loading dashboard…", loadError: "Could not load dashboard.", orderingTitle: "Storefront ordering", orderingBody: "Turn off ordering to hide prices and cart controls from the storefront.", settingsLoading: "Loading storefront settings…", settingsError: "Could not load storefront settings.", orderingError: "Could not update storefront ordering.", enabled: "Ordering enabled", disabled: "Ordering disabled", businessTitle: "Business details and delivery", businessBody: "Enter verified business information. It appears on the About us page and on invoices.", gatewayNote: "Payment-link selection is not a payment-gateway integration. Connect and verify your Qatar-licensed provider separately before launch.", businessError: "Could not save business details.", cr: "Commercial Registration (CR) number", license: "E-commerce license number", address: "Registered business address", email: "Customer service email", phone: "Qatar customer service phone", saving: "Saving…", save: "Save business details" };
  const dashboard = useQuery({ queryKey: ["admin", "dashboard"], queryFn: adminApi.dashboard });
  const settings = useStoreSettings();
  const queryClient = useQueryClient();
  const updateOrdering = useMutation({
    mutationFn: adminApi.updateOrderingEnabled,
    onSuccess: (updated) => {
      queryClient.setQueryData(["storefront-settings"], updated);
    },
  });
  const updateBusiness = useMutation({
    mutationFn: adminApi.updateBusinessSettings,
    onSuccess: (updated) => queryClient.setQueryData(["storefront-settings"], updated),
  });
  const [business, setBusiness] = useState<Omit<StoreSettings, "orderingEnabled" | "fawran">>({
    commercialRegistration: null,
    ecommerceLicense: null,
    businessAddress: null,
    supportEmail: null,
    supportPhone: null,
  });
  useEffect(() => {
    if (!settings.data) return;
    const { commercialRegistration, ecommerceLicense, businessAddress, supportEmail, supportPhone } = settings.data;
    setBusiness({ commercialRegistration, ecommerceLicense, businessAddress, supportEmail, supportPhone });
  }, [settings.data]);
  const stats = dashboard.data ? [
    { label: t.ordersToday, value: String(dashboard.data.ordersToday) },
    { label: t.pendingOrders, value: String(dashboard.data.pendingOrders) },
    { label: t.confirmedOrders, value: String(dashboard.data.confirmedOrders) },
    { label: t.pending, value: `QAR ${dashboard.data.pendingPayoutsQar}` },
  ] : [];
  return (
    <section className="page-shell admin-page" data-testid="admin-dashboard-page">
      <div className="page-shell__header">
        <p className="eyebrow">{content.admin.dashboard}</p>
        <h1>{content.admin.dashboard}</h1>
      </div>

      <div className="metric-grid">
        {stats.map((stat) => (
          <article key={stat.label} className="metric-card">
            <p>{stat.label}</p>
            <strong>{stat.value}</strong>
          </article>
        ))}
      </div>
      {dashboard.isPending ? <p className="admin-state" role="status">{t.loading}</p> : null}
      {dashboard.isError ? <p className="admin-state" role="alert">{t.loadError}</p> : null}

      <section className="admin-store-settings" aria-labelledby="ordering-setting-title">
        <div>
          <h2 id="ordering-setting-title">{t.orderingTitle}</h2>
          <p>{t.orderingBody}</p>
        </div>
        {settings.isPending ? <p role="status">{t.settingsLoading}</p> : null}
        {settings.isError ? <p role="alert">{t.settingsError}</p> : null}
        {updateOrdering.isError ? <p role="alert">{t.orderingError}</p> : null}
        {updateOrdering.isPending || updateOrdering.isSuccess ? <p role="status" className="admin-product-save-status">{updateOrdering.isPending ? t.saving : isArabic ? "تم حفظ حالة الطلبات" : "Ordering setting saved"}</p> : null}
        {settings.data ? (
          <label className="admin-ordering-toggle">
            <input
              type="checkbox"
              checked={settings.data.orderingEnabled}
              disabled={updateOrdering.isPending}
              onChange={(event) => updateOrdering.mutate(event.target.checked)}
            />
            <span>{settings.data.orderingEnabled ? t.enabled : t.disabled}</span>
          </label>
        ) : null}
      </section>

      <SheetSyncPanel />

      <section className="admin-business-settings" aria-labelledby="business-setting-title">
        <div>
          <h2 id="business-setting-title">{t.businessTitle}</h2>
          <p>{t.businessBody}</p>
          <p>{t.gatewayNote}</p>
        </div>
        {updateBusiness.isError ? <p role="alert">{t.businessError}</p> : null}
        {updateBusiness.isSuccess ? <p role="status" className="admin-product-save-status">{isArabic ? "تم حفظ بيانات المنشأة" : "Business settings saved"}</p> : null}
        <form
          className="admin-business-settings__form"
          onChange={() => { if (!updateBusiness.isPending) updateBusiness.reset(); }}
          onSubmit={(event) => {
            event.preventDefault();
            if (!updateBusiness.isPending) updateBusiness.mutate(business);
          }}
        >
          <label>{t.cr}
            <input value={business.commercialRegistration ?? ""} onChange={(event) => setBusiness({ ...business, commercialRegistration: event.target.value || null })} />
          </label>
          <label>{t.license}
            <input value={business.ecommerceLicense ?? ""} onChange={(event) => setBusiness({ ...business, ecommerceLicense: event.target.value || null })} />
          </label>
          <label>{t.address}
            <input value={business.businessAddress ?? ""} onChange={(event) => setBusiness({ ...business, businessAddress: event.target.value || null })} />
          </label>
          <label>{t.email}
            <input type="email" value={business.supportEmail ?? ""} onChange={(event) => setBusiness({ ...business, supportEmail: event.target.value || null })} />
          </label>
          <label>{t.phone}
            <input type="tel" value={business.supportPhone ?? ""} onChange={(event) => setBusiness({ ...business, supportPhone: event.target.value || null })} />
          </label>
          <button type="submit" className="primary-button" disabled={updateBusiness.isPending}>
            {updateBusiness.isPending ? t.saving : t.save}
          </button>
        </form>
      </section>

    </section>
  );
}
