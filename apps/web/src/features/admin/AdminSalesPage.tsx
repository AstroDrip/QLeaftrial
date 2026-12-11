import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSiteLanguage } from "../../app/providers";
import { adminApi } from "./admin-api";

type RangeMode = "all" | "day" | "week" | "month";

function qatarToday(): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Qatar",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const pick = (type: "year" | "month" | "day") =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

function dateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function reportRange(mode: RangeMode, reference: string): { from?: string; to?: string } {
  if (mode === "all") return {};
  const referenceDate = new Date(`${reference}T00:00:00Z`);

  if (mode === "day") {
    const to = new Date(referenceDate);
    to.setUTCDate(to.getUTCDate() + 1);
    return { from: reference, to: dateString(to) };
  }

  if (mode === "week") {
    const start = new Date(referenceDate);
    const weekday = start.getUTCDay();
    const daysFromMonday = (weekday + 6) % 7;
    start.setUTCDate(start.getUTCDate() - daysFromMonday);
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 7);
    return { from: dateString(start), to: dateString(end) };
  }

  const start = new Date(Date.UTC(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth(), 1));
  const end = new Date(Date.UTC(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth() + 1, 1));
  return { from: dateString(start), to: dateString(end) };
}

function formatDay(value: string, language: "en" | "ar"): string {
  return new Intl.DateTimeFormat(language === "ar" ? "ar-QA" : "en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${value}T00:00:00Z`));
}

// The report's end date is exclusive, so the last day shown is the day before it.
function rangeLabel(range: { from?: string; to?: string }, language: "en" | "ar"): string | null {
  if (!range.from || !range.to) return null;
  const last = new Date(`${range.to}T00:00:00Z`);
  last.setUTCDate(last.getUTCDate() - 1);
  const end = dateString(last);
  return end === range.from ? formatDay(range.from, language) : `${formatDay(range.from, language)} – ${formatDay(end, language)}`;
}

export function AdminSalesPage() {
  const { content, language, isArabic } = useSiteLanguage();
  const t = isArabic
    ? { range: "الفترة", modes: { all: "الكل", day: "يوم", week: "أسبوع", month: "شهر" }, reference: "التاريخ المرجعي", allTime: "كل الفترات", loading: "جارٍ تحميل المبيعات…", error: "تعذر تحميل تقرير المبيعات.", orders: "الطلبات التي تم توصيلها", revenue: "قيمة المنتجات", paid: "المنتجات المدفوعة", unpaid: "المنتجات غير المدفوعة", delivery: "رسوم التوصيل", total: "الإجمالي مع التوصيل", paidTotal: "الإجمالي المدفوع", unpaidTotal: "الإجمالي غير المدفوع", byDay: "المبيعات حسب اليوم", date: "التاريخ", count: "الطلبات", top: "الأكثر مبيعًا", noDays: "لا توجد طلبات تم توصيلها في هذه الفترة.", noItems: "لا توجد مبيعات لطلبات تم توصيلها في هذه الفترة.", note: "تُحتسب الطلبات التي تم توصيلها فقط. قيمة المنتجات ورسوم التوصيل معروضة كلٌّ على حدة، والإجمالي يجمعهما." }
    : { range: "Range", modes: { all: "All", day: "Day", week: "Week", month: "Month" }, reference: "Reference date", allTime: "All time", loading: "Loading sales…", error: "Could not load the sales report.", orders: "Delivered orders", revenue: "Merchandise", paid: "Merchandise paid", unpaid: "Merchandise unpaid", delivery: "Delivery charges", total: "Total with delivery", paidTotal: "Total paid", unpaidTotal: "Total unpaid", byDay: "Sales by day", date: "Date", count: "Orders", top: "Top plants sold", noDays: "No delivered orders in this range.", noItems: "No sales of delivered plants in this range.", note: "Only delivered orders are counted. Merchandise and delivery charges are shown separately; the total adds them together." };
  const [mode, setMode] = useState<RangeMode>("all");
  const [referenceDate, setReferenceDate] = useState(qatarToday);
  const range = useMemo(() => reportRange(mode, referenceDate), [mode, referenceDate]);
  const report = useQuery({
    queryKey: ["admin", "sales", range.from ?? "all", range.to ?? "all"],
    queryFn: () => adminApi.sales(range.from, range.to),
  });
  const metrics = report.data ? [
    [t.orders, String(report.data.orders)],
    [t.revenue, `QAR ${report.data.revenueQar}`],
    [t.paid, `QAR ${report.data.paidRevenueQar}`],
    [t.unpaid, `QAR ${report.data.unpaidRevenueQar}`],
    [t.delivery, `QAR ${report.data.deliveryQar ?? 0}`],
    [t.total, `QAR ${report.data.totalQar ?? report.data.revenueQar}`],
    [t.paidTotal, `QAR ${report.data.paidTotalQar ?? report.data.paidRevenueQar}`],
    [t.unpaidTotal, `QAR ${report.data.unpaidTotalQar ?? report.data.unpaidRevenueQar}`],
  ] : [];

  return (
    <section className="page-shell admin-page" data-testid="admin-sales-page">
      <div className="page-shell__header">
        <p className="eyebrow">{content.admin.sales}</p>
        <h1>{content.admin.sales}</h1>
        <p className="admin-page__lead">{t.note}</p>
      </div>

      <div className="admin-sales-controls">
        <div className="segmented" role="group" aria-label={t.range}>
          {(["all", "day", "week", "month"] as const).map((option) => (
            <button key={option} type="button" aria-pressed={mode === option} onClick={() => setMode(option)}>
              {t.modes[option]}
            </button>
          ))}
        </div>
        {mode !== "all" ? (
          <label className="admin-sales-controls__date">
            <span>{t.reference}</span>
            <input type="date" value={referenceDate} onChange={(event) => setReferenceDate(event.target.value || qatarToday())} />
          </label>
        ) : null}
        <p className="admin-sales-controls__range" aria-live="polite">{rangeLabel(range, language) ?? t.allTime}</p>
      </div>

      {report.isPending ? <p className="admin-state" role="status">{t.loading}</p> : null}
      {report.isError ? <p className="admin-state" role="alert">{t.error}</p> : null}

      {report.data ? (
        <>
          <div className="metric-grid admin-sales-metrics" data-testid="sales-metrics">
            {metrics.map(([label, value]) => (
              <article key={label} className="metric-card">
                <p>{label}</p>
                <strong>{value}</strong>
              </article>
            ))}
          </div>

          <div className="admin-sales-sections">
            <section className="admin-panel" aria-labelledby="sales-by-day">
              <h2 id="sales-by-day">{t.byDay}</h2>
              {report.data.byDay.length ? (
                <div className="admin-sales-table-scroll" role="region" aria-label={t.byDay} tabIndex={0}><table className="admin-table">
                  <thead>
                    <tr><th scope="col">{t.date}</th><th scope="col">{t.count}</th><th scope="col">{t.revenue}</th><th scope="col">{t.delivery}</th><th scope="col">{t.total}</th></tr>
                  </thead>
                  <tbody>
                    {report.data.byDay.map((day) => (
                      <tr key={day.date}>
                        <td>{formatDay(day.date, language)}</td>
                        <td>{day.orders}</td>
                        <td>QAR {day.revenueQar}</td>
                        <td>QAR {day.deliveryQar ?? 0}</td>
                        <td>QAR {day.totalQar ?? day.revenueQar}</td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              ) : <p className="admin-empty">{t.noDays}</p>}
            </section>

            <section className="admin-panel" aria-labelledby="sales-top">
              <h2 id="sales-top">{t.top}</h2>
              {report.data.topItems.length ? (
                <ol className="admin-top-items">
                  {report.data.topItems.map((item) => (
                    <li key={item.productId}>
                      <span>{item.name}</span>
                      <strong>{item.quantity}</strong>
                    </li>
                  ))}
                </ol>
              ) : <p className="admin-empty">{t.noItems}</p>}
            </section>
          </div>
        </>
      ) : null}
    </section>
  );
}
