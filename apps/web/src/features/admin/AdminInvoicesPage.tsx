import { AdminPager, type PageSize } from "./admin-list";
import { Fragment, useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useSiteLanguage } from "../../app/providers";
import { adminApi } from "./admin-api";
import { groupByDay, invoiceNumber, invoiceTotal, invoiceWeek, isInvoiceable, type PaymentFilter } from "./invoice-utils";
import { InvoiceDocument } from "./AdminInvoicePage";
import "./invoice.css";
import { SheetSyncPanel } from "./SheetSyncPanel";

const copy = {
  en: {
    lead: "One invoice per order, grouped by the day it was placed (Qatar time). Declined orders are not listed.",
    payment: "Payment", modes: { all: "All", paid: "Paid", unpaid: "Unpaid" } as Record<PaymentFilter, string>, from: "From", to: "To", clear: "Clear dates",
    invoices: "Invoices", total: "Total", paid: "Paid", unpaid: "Unpaid", view: "View / print", loading: "Loading invoices…", error: "Could not load invoices.",
    empty: "No invoices match these filters.", status: { PAID: "Paid", PENDING: "Pending", FAILED: "Failed" } as Record<string, string>,
  },
  ar: {
    lead: "فاتورة لكل طلب، مجمّعة حسب يوم الطلب (بتوقيت قطر). لا تظهر الطلبات المرفوضة.",
    payment: "الدفع", modes: { all: "الكل", paid: "مدفوع", unpaid: "غير مدفوع" } as Record<PaymentFilter, string>, from: "من", to: "إلى", clear: "مسح التواريخ",
    invoices: "الفواتير", total: "الإجمالي", paid: "المدفوع", unpaid: "غير المدفوع", view: "عرض / طباعة", loading: "جارٍ تحميل الفواتير…", error: "تعذر تحميل الفواتير.",
    empty: "لا توجد فواتير مطابقة لهذه الفلاتر.", status: { PAID: "مدفوع", PENDING: "معلق", FAILED: "فشل" } as Record<string, string>,
  },
};

function formatDay(day: string, language: "en" | "ar"): string {
  return new Intl.DateTimeFormat(language === "ar" ? "ar-QA-u-nu-latn" : "en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(new Date(`${day}T00:00:00Z`));
}

export function AdminInvoicesPage() {
  const { content, language } = useSiteLanguage();
  const t = copy[language];
  const [payment, setPayment] = useState<PaymentFilter>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(25);
  const [search, setSearch] = useState("");
  const [groupByWeek, setGroupByWeek] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const isArabic = language === "ar";
  useEffect(() => { setPage(1); }, [from, to, payment, pageSize, search]);
  // One page of invoices from the server; the totals cover the whole filter and each day's total the whole day.
  const params = { page, pageSize, q: search.trim() || undefined, from: from || undefined, to: to || undefined, payment };
  const orders = useQuery({ queryKey: ["admin", "orders", "invoices", params], queryFn: () => adminApi.invoicesPage(params), placeholderData: keepPreviousData });
  const days = useMemo(() => groupByDay(orders.data?.items ?? []).map((group) => ({ ...group, totalQar: orders.data?.dayTotals[group.day] ?? group.totalQar })), [orders.data]);
  const totals = orders.data?.totals ?? { count: 0, totalQar: 0, paidQar: 0, unpaidQar: 0 };
  const metrics: Array<[string, string]> = [[t.invoices, String(totals.count)], [t.total, `QAR ${totals.totalQar}`], [t.paid, `QAR ${totals.paidQar}`], [t.unpaid, `QAR ${totals.unpaidQar}`]];
  const batch = useMutation({ mutationFn: async () => {
    const current = await Promise.all(selected.map(adminApi.order));
    if (current.some((order) => !isInvoiceable(order))) throw new Error("A selected invoice is no longer available");
    return current;
  } });

  if (batch.data) return (
    <section className="page-shell admin-page invoice-batch">
      <div className="invoice-toolbar">
        <button type="button" className="primary-button primary-button--secondary" onClick={() => batch.reset()}>{isArabic ? "العودة إلى الفواتير" : "Back to invoices"}</button>
        <button type="button" className="primary-button" onClick={() => window.print()}>{isArabic ? "طباعة / حفظ PDF" : "Print / save as PDF"}</button>
      </div>
      {batch.data.map((order) => <InvoiceDocument key={order.id} order={order} language={language} />)}
    </section>
  );

  return (
    <section className="page-shell admin-page" data-testid="admin-invoices-page">
      <div className="page-shell__header">
        <p className="eyebrow">{content.admin.invoices}</p>
        <h1>{content.admin.invoices}</h1>
        <p className="admin-page__lead">{t.lead}</p>
      </div>

      <SheetSyncPanel />
      <div className="invoice-filters">
        <label className="invoice-filters__search">{isArabic ? "البحث في الفواتير" : "Search invoices"}
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
        <div className="segmented" role="group" aria-label={t.payment}>
          {(["all", "paid", "unpaid"] as const).map((mode) => (
            <button key={mode} type="button" aria-pressed={payment === mode} onClick={() => setPayment(mode)}>{t.modes[mode]}</button>
          ))}
        </div>
        <label>{t.from}<input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} /></label>
        <label>{t.to}<input type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} /></label>
        {from || to ? <button type="button" className="primary-button primary-button--secondary" onClick={() => { setFrom(""); setTo(""); }}>{t.clear}</button> : null}
        <label className="invoice-filters__grouping">{isArabic ? "التجميع" : "Grouping"}
          <select value={groupByWeek ? "week" : "day"} onChange={(event) => setGroupByWeek(event.target.value === "week")}>
            <option value="day">{isArabic ? "يومي" : "Daily"}</option>
            <option value="week">{isArabic ? "أسبوعي" : "Weekly"}</option>
          </select>
        </label>
        {selected.length > 0 ? <button type="button" className="primary-button" disabled={batch.isPending} onClick={() => batch.mutate()}>
          {isArabic ? `معاينة الفواتير المحددة (${selected.length})` : `Preview selected invoices (${selected.length})`}
        </button> : null}
      </div>

      {orders.isPending ? <p className="admin-state" role="status">{t.loading}</p> : null}
      {orders.isError ? <p className="admin-state" role="alert">{t.error}</p> : null}
      {batch.isError ? <p className="admin-state" role="alert">{t.error}</p> : null}

      {orders.isSuccess ? (
        <>
          <div className="metric-grid">
            {metrics.map(([label, value]) => <article key={label} className="metric-card"><p>{label}</p><strong>{value}</strong></article>)}
          </div>
          {days.length === 0 ? <p className="admin-empty">{t.empty}</p> : null}
          {days.map((group, index) => {
            const week = invoiceWeek(group.day);
            return <Fragment key={group.day}>
            {groupByWeek && (!index || invoiceWeek(days[index - 1].day).start !== week.start) ? <h2>
              {formatDay(week.start, language)} – {formatDay(week.end, language)}
            </h2> : null}
            <section className="invoice-day" aria-label={formatDay(group.day, language)}>
              <div className="invoice-day__head"><h2>{formatDay(group.day, language)}</h2><span>QAR {group.totalQar}</span></div>
              <ul className="invoice-rows">
                {group.orders.map((order) => (
                  <li key={order.id} className="invoice-row">
                    <label className="invoice-row__number invoice-row__select" dir="ltr">
                      <input type="checkbox" checked={selected.includes(order.id)} aria-label={`${isArabic ? "تحديد" : "Select"} ${invoiceNumber(order)}`}
                        disabled={!selected.includes(order.id) && selected.length >= 25}
                        onChange={(event) => setSelected((items) => event.target.checked ? [...items, order.id] : items.filter((id) => id !== order.id))} />
                      <span>{invoiceNumber(order)}</span>
                    </label>
                    <span>{order.customerName}</span>
                    <span className="status-pill">{t.status[order.paymentStatus] ?? order.paymentStatus}</span>
                    <span className="invoice-row__total">QAR {invoiceTotal(order)}</span>
                    <Link to={`/admin/invoices/${order.id}`} className="primary-button primary-button--secondary">{t.view}</Link>
                  </li>
                ))}
              </ul>
            </section>
            </Fragment>;
          })}
          <AdminPager page={orders.data.page} pageSize={orders.data.pageSize} totalItems={orders.data.totalItems} totalPages={orders.data.totalPages}
            isArabic={language === "ar"} busy={orders.isFetching} onPage={(next) => { setPage(next); window.scrollTo({ top: 0, behavior: "smooth" }); }} onPageSize={setPageSize} />
        </>
      ) : null}
    </section>
  );
}
