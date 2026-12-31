import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { useSiteLanguage, useStoreSettings } from "../../app/providers";
import { adminApi, type AdminOrder } from "./admin-api";
import { invoiceUrl, whatsappPhone } from "./order-messages";
import { invoiceNumber, invoiceTotal, isInvoiceable } from "./invoice-utils";
import { FREE_DELIVERY_THRESHOLD_QAR } from "../cart/delivery-rules";
import "./invoice.css";

const copy = {
  en: {
    title: "Invoice", back: "All invoices", print: "Print / save as PDF", loading: "Loading invoice…", missing: "This invoice could not be found.", declined: "Declined orders do not have an invoice.",
    number: "Invoice no.", date: "Date", time: "Time (Qatar)", orderNo: "Order no.", billTo: "Billed to", method: { COD: "Cash on delivery", FAWRAN: "Account Transfer" },
    item: "Item", qty: "Qty", amount: "Amount (QAR)", subtotal: "Subtotal", delivery: "Delivery", freeDelivery: "Free", total: "Total", notes: "Delivery notes", toConfirm: "To be confirmed", startingTotal: "Starting total", startingNote: "Outdoor plant prices are starting prices, to be confirmed with you.", totalBefore: "Product subtotal", each: "each",
    cr: "Commercial Registration", license: "E-commerce license", thanks: "Thank you for choosing QLeaves.",
  },
  ar: {
    title: "فاتورة", back: "كل الفواتير", print: "طباعة / حفظ PDF", loading: "جارٍ تحميل الفاتورة…", missing: "تعذر العثور على هذه الفاتورة.", declined: "الطلبات المرفوضة ليس لها فاتورة.",
    number: "رقم الفاتورة", date: "التاريخ", time: "الوقت (بتوقيت قطر)", orderNo: "رقم الطلب", billTo: "العميل", method: { COD: "الدفع عند الاستلام", FAWRAN: "تحويل بنكي" },
    item: "المنتج", qty: "الكمية", amount: "المبلغ (QAR)", subtotal: "المجموع الفرعي", delivery: "التوصيل", freeDelivery: "مجاني", total: "الإجمالي", notes: "ملاحظات التوصيل", toConfirm: "سيتم تأكيده", startingTotal: "الإجمالي المبدئي", startingNote: "أسعار النباتات الخارجية هي أسعار البداية وسيتم تأكيدها معك.", totalBefore: "المجموع الفرعي للمنتجات", each: "للقطعة",
    cr: "السجل التجاري", license: "ترخيص التجارة الإلكترونية", thanks: "شكرًا لاختياركم QLeaves.",
  },
};

// Qatar time, whatever the browser's time zone; the date and the time are shown on separate lines.
function qatarTime(iso: string, language: "en" | "ar", part: "date" | "time"): string {
  const options: Intl.DateTimeFormatOptions = part === "date"
    ? { timeZone: "Asia/Qatar", day: "numeric", month: "long", year: "numeric" }
    : { timeZone: "Asia/Qatar", hour: "numeric", minute: "2-digit", hour12: true };
  return new Intl.DateTimeFormat(language === "ar" ? "ar-QA-u-nu-latn" : "en-GB", options).format(new Date(iso));
}

// Numbers and codes keep their left-to-right order inside Arabic text.
const Ltr = ({ children }: { children: ReactNode }) => <bdi dir="ltr">{children}</bdi>;

// The part of an order an invoice needs; customers receive this without their email address.
export type InvoiceOrder = Pick<AdminOrder, "id" | "orderNumber" | "createdAt" | "customerName" | "phone" | "addressLine1" | "area" | "deliveryNotes" | "paymentMethod" | "paymentStatus" | "status" | "subtotalQar" | "deliveryFeeQar" | "deliveryChargePending" | "priceConfirmationPending"> & {
  items: Array<Pick<AdminOrder["items"][number], "id" | "productName" | "sku" | "unitPriceQar" | "quantity">>;
};

export function InvoiceDocument({ order, language }: { order: InvoiceOrder; language: "en" | "ar" }) {
  const t = copy[language];
  const settings = useStoreSettings().data;
  // Contact lines go in the top band, the legal numbers in the footer; any the shop has not filled in are left out.
  const contact = [
    settings?.businessAddress ? { key: "address", text: settings.businessAddress, ltr: false } : null,
    settings?.supportPhone ? { key: "phone", text: settings.supportPhone, ltr: true } : null,
    settings?.supportEmail ? { key: "email", text: settings.supportEmail, ltr: true } : null,
  ].filter((line): line is { key: string; text: string; ltr: boolean } => Boolean(line));
  const legal = [
    settings?.commercialRegistration ? `${t.cr}: ${settings.commercialRegistration}` : null,
    settings?.ecommerceLicense ? `${t.license}: ${settings.ecommerceLicense}` : null,
  ].filter((line): line is string => Boolean(line));
  // A delivery line only when the order has one; the subtotal is shown only then, since otherwise it equals the total.
  const delivery = order.deliveryChargePending ? t.toConfirm : order.deliveryFeeQar > 0 ? String(order.deliveryFeeQar) : order.subtotalQar >= FREE_DELIVERY_THRESHOLD_QAR ? t.freeDelivery : null;

  return (
    <article className="invoice" dir={language === "ar" ? "rtl" : "ltr"} lang={language} data-testid="invoice" aria-labelledby="invoice-title">
      <h1 id="invoice-title" className="sr-only">{t.title} {invoiceNumber(order)}</h1>
      <header className="invoice__band">
        <div className="invoice__brand">
          <img className="invoice__logo" src="/brand/qleaves-logo-white-life-in-every-leaf.svg" alt="QLeaves — Life In Every Leaf" width={150} height={52} />
          {contact.length ? (
            <address className="invoice__contact">
              {contact.map((line) => <span key={line.key}>{line.ltr ? <Ltr>{line.text}</Ltr> : line.text}</span>)}
            </address>
          ) : null}
        </div>
        {/* The leaf line pattern from the site, in its own grid cell so it never sits under any text. */}
        <div className="invoice__motif" aria-hidden="true"><span /></div>
      </header>

      <div className="invoice__body">
        <div className="invoice__sheet">
          <div className="invoice__top">
            <section className="invoice__customer" aria-labelledby="invoice-billed-to">
              <h2 id="invoice-billed-to">{t.billTo}</h2>
              <p className="invoice__name">{order.customerName}</p>
              <p><Ltr>{order.phone}</Ltr></p>
              <p className="invoice__muted">{order.addressLine1}, {order.area}</p>
              {order.deliveryNotes ? <p className="invoice__muted">{t.notes}: {order.deliveryNotes}</p> : null}
            </section>
            <dl className="invoice__facts">
              <div><dt>{t.number}</dt><dd><Ltr>{invoiceNumber(order)}</Ltr></dd></div>
              <div><dt>{t.orderNo}</dt><dd><Ltr>{order.orderNumber}</Ltr></dd></div>
              <div><dt>{t.date}</dt><dd>{qatarTime(order.createdAt, language, "date")}</dd></div>
              <div><dt>{t.time}</dt><dd>{qatarTime(order.createdAt, language, "time")}</dd></div>
            </dl>
          </div>

          <table className="invoice__lines">
            <thead>
              <tr><th scope="col">{t.item}</th><th scope="col">{t.qty}</th><th scope="col">{t.amount}</th></tr>
            </thead>
            <tbody>
              {order.items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <span className="invoice__item">{item.productName}</span>
                    <span className="invoice__item-meta"><Ltr>{item.sku}</Ltr><span><Ltr>{item.unitPriceQar}</Ltr> {t.each}</span></span>
                  </td>
                  <td>{item.quantity}</td>
                  <td>{item.unitPriceQar * item.quantity}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="invoice__summary">
            {delivery ? (
              <dl className="invoice__totals">
                <div><dt>{t.subtotal}</dt><dd>{order.subtotalQar}</dd></div>
                <div><dt>{t.delivery}</dt><dd>{delivery}</dd></div>
              </dl>
            ) : null}
            {/* The dark bar: the total, and under it how the order is paid. */}
            <div className="invoice__grand">
              <dl>
                <div><dt>{order.priceConfirmationPending ? t.startingTotal : order.deliveryChargePending ? t.totalBefore : t.total}</dt><dd><Ltr>{order.deliveryChargePending ? order.subtotalQar : invoiceTotal(order)} QAR</Ltr></dd></div>
              </dl>
              <p className="invoice__payment">{t.method[order.paymentMethod]}</p>
            </div>
          </div>

          <footer className="invoice__foot">
            {order.priceConfirmationPending ? <p className="invoice__muted" role="note">{t.startingNote}</p> : null}
            <p className="invoice__thanks">{t.thanks}</p>
            {legal.map((line) => <p key={line} className="invoice__muted">{line}</p>)}
          </footer>
        </div>
      </div>
      <div className="invoice__base" aria-hidden="true" />
    </article>
  );
}

export function AdminInvoicePage() {
  const { orderId } = useParams();
  const { language } = useSiteLanguage();
  const t = copy[language];
  // Just this order, not the whole order list.
  const orders = useQuery({ queryKey: ["admin", "orders", "one", orderId], queryFn: () => adminApi.order(orderId ?? ""), enabled: Boolean(orderId), retry: false });
  const order = orders.data;
  const share = order && isInvoiceable(order) && order.invoiceToken && whatsappPhone(order.phone)
    ? `https://wa.me/${whatsappPhone(order.phone)}?text=${encodeURIComponent(invoiceUrl(order, window.location.origin))}`
    : null;

  return (
    <section className="page-shell admin-page invoice-page" data-testid="admin-invoice-page">
      <div className="invoice-toolbar">
        <Link to="/admin/invoices" className="primary-button primary-button--secondary">{t.back}</Link>
        {order && isInvoiceable(order) ? <button type="button" className="primary-button" onClick={() => window.print()}>{t.print}</button> : null}
        {share ? <a className="primary-button primary-button--secondary" href={share} target="_blank" rel="noreferrer">
          {language === "ar" ? "مشاركة عبر واتساب" : "Share on WhatsApp"}
        </a> : null}
      </div>
      {orders.isPending ? <p className="admin-state" role="status">{t.loading}</p> : null}
      {orders.isError ? <p className="admin-state" role="alert">{t.missing}</p> : null}
      {orders.isSuccess && !order ? <p className="admin-state" role="alert">{t.missing}</p> : null}
      {order && !isInvoiceable(order) ? <p className="admin-state" role="alert">{t.declined}</p> : null}
      {order && isInvoiceable(order) ? <InvoiceDocument order={order} language={language} /> : null}
    </section>
  );
}
