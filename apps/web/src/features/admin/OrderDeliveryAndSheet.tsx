import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { adminApi, type AdminOrder } from "./admin-api";
import { ApiClientError } from "../../lib/api-error";
import { friendlyError } from "../../lib/friendly-error";
import { whatsappPhone } from "./order-messages";
import { FREE_DELIVERY_THRESHOLD_QAR } from "../cart/delivery-rules";

// The owner-confirmed delivery charge and the order's Google Sheets status.
export function OrderDeliveryAndSheet({ order, isArabic }: { order: AdminOrder; isArabic: boolean }) {
  const queryClient = useQueryClient();
  const [fee, setFee] = useState("");
  const [error, setError] = useState<string | null>(null);
  const t = isArabic
    ? { pending: "رسوم التوصيل: يجب تأكيدها مع العميل", label: "رسوم التوصيل (ر.ق)", save: "تأكيد الرسوم", saving: "جارٍ الحفظ…", invalid: "أدخل رقمًا صحيحًا من 0 أو أكثر", failed: "تعذر حفظ الرسوم", confirmed: (value: number) => `رسوم التوصيل المؤكدة: ${value} ر.ق`, free: "توصيل مجاني", sheetFailed: "لم يتم تحديث جدول Google لهذا الطلب.", retry: "إعادة المحاولة", retrying: "جارٍ المحاولة…", sheetDone: "تم التحديث في جدول Google" }
    : { pending: "Delivery charge: to confirm with the customer", label: "Delivery charge (QAR)", save: "Confirm charge", saving: "Saving…", invalid: "Enter a whole number, 0 or more", failed: "Could not save the charge", confirmed: (value: number) => `Delivery charge confirmed: ${value} QAR`, free: "Free delivery", sheetFailed: "This order is not in the Google Sheet yet.", retry: "Retry", retrying: "Retrying…", sheetDone: "In the Google Sheet" };

  // The email that tells the shop about this order: sent, waiting, failed (with a retry), or not set up.
  const e = isArabic
    ? { sent: "تم إرسال بريد الطلب", waiting: "بريد الطلب في انتظار الإرسال", failed: "لم يُرسل بريد الطلب", off: "بريد الطلبات غير مُعدّ", retry: "إعادة الإرسال", retrying: "جارٍ الإرسال…", retryFailed: "تعذّر الإرسال. حاول لاحقًا" }
    : { sent: "Order email sent", waiting: "Order email waiting to be sent", failed: "Order email was not delivered", off: "Order emails are not set up", retry: "Send again", retrying: "Sending…", retryFailed: "Could not send. Try again later" };
  const email = order.notifications?.find((notification) => notification.eventType === "ORDER_CREATED") ?? null;

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
  const resend = useMutation({ mutationFn: () => adminApi.retryNotification(email!.id), onSettled: refresh });
  const confirm = useMutation({
    mutationFn: (value: number) => adminApi.confirmDeliveryFee(order.id, value),
    onSuccess: () => { setFee(""); setError(null); return refresh(); },
    onError: () => setError(t.failed),
  });
  const retry = useMutation({ mutationFn: () => adminApi.syncOrderToSheet(order.id), onSettled: refresh });

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = Number(fee);
    if (fee.trim() === "" || !Number.isInteger(value) || value < 0) { setError(t.invalid); return; }
    confirm.mutate(value);
  }

  const freeDelivery = !order.deliveryChargePending && order.deliveryFeeQar === 0 && order.subtotalQar >= FREE_DELIVERY_THRESHOLD_QAR;
  const showDelivery = order.deliveryChargePending || Boolean(order.deliveryFeeConfirmedAt) || freeDelivery;
  const sheetEligible = order.status === "DELIVERED" && order.paymentStatus === "PAID";
  const sheetJob = order.notifications?.find(notification => notification.eventType === "SHEET_SYNC");
  const sheetWaiting = sheetJob?.status === "PENDING" || sheetJob?.status === "SENDING";
  const showSheet = Boolean(order.sheetSyncError) || Boolean(order.sheetSyncedAt) || (sheetEligible && sheetWaiting);
  const showPrices = (order.items ?? []).some((item) => item.priceToConfirm);
  const showReviewLink = order.status === "DELIVERED";
  if (!showDelivery && !showSheet && !email && !showPrices && !showReviewLink) return null;

  return (
    <div className="admin-order-extras">
      {showPrices && order.status !== "CANCELLED" ? <PriceConfirmation order={order} isArabic={isArabic} onSaved={refresh} /> : null}
      {showReviewLink ? <ReviewLink order={order} isArabic={isArabic} /> : null}
      {order.deliveryChargePending && order.status !== "CANCELLED" ? (
        <form className="admin-order-delivery" onSubmit={submit} data-testid="delivery-charge-form">
          <p className="admin-order-delivery__note" role="note">{t.pending}</p>
          <div className="admin-order-delivery__row">
            <label>
              <span>{t.label}</span>
              <input type="number" inputMode="numeric" min={0} step={1} value={fee} onChange={(event) => setFee(event.target.value)} />
            </label>
            <button type="submit" className="admin-order-extras__button" disabled={confirm.isPending}>{confirm.isPending ? t.saving : t.save}</button>
          </div>
          {error ? <p className="admin-order-extras__error" role="alert">{error}</p> : null}
        </form>
      ) : order.deliveryFeeConfirmedAt ? (
        <p className="admin-order-delivery__done">{t.confirmed(order.deliveryFeeQar)}</p>
      ) : freeDelivery ? <p className="admin-order-delivery__done">{t.free}</p> : null}
      {order.sheetSyncError ? (
        <div className="admin-order-sheet" role="status">
          <span>{isArabic ? "تعذر تحديث جدول Google لهذا الطلب." : "Google Sheets reconciliation failed."}</span>
          <button type="button" className="admin-order-extras__button" onClick={() => retry.mutate()} disabled={retry.isPending}>{retry.isPending ? t.retrying : t.retry}</button>
        </div>
      ) : sheetWaiting && showSheet ? (
        <p className="admin-order-sheet">{isArabic ? "بانتظار تحديث جدول Google" : "Google Sheets update pending"}</p>
      ) : order.sheetSyncedAt ? (
        <p className="admin-order-sheet admin-order-sheet--ok">{sheetEligible ? t.sheetDone : isArabic ? "تمت المزامنة سابقًا؛ الطلب ليس بيعًا مكتملًا مدفوعًا" : "Previously synced; not a completed paid sale"}</p>
      ) : null}
      {email?.status === "FAILED" ? (
        <div className="admin-order-sheet" role="status" data-testid="order-email-status">
          <span>{resend.isError || resend.data?.status === "FAILED" ? e.retryFailed : e.failed}</span>
          <button type="button" className="admin-order-extras__button" onClick={() => resend.mutate()} disabled={resend.isPending}>{resend.isPending ? e.retrying : e.retry}</button>
        </div>
      ) : email ? (
        <p className="admin-order-sheet admin-order-sheet--ok" data-testid="order-email-status">
          {email.status === "SENT" ? e.sent : email.status === "DISABLED" ? e.off : e.waiting}
        </p>
      ) : null}
    </div>
  );
}

function ReviewLink({ order, isArabic }: { order: AdminOrder; isArabic: boolean }) {
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const t = isArabic
    ? { generate: "إنشاء رابط تقييم", loading: "جارٍ تجهيز الرابط…", copy: "نسخ الرابط", copied: "تم نسخ الرابط", copyFailed: "تعذر النسخ تلقائيًا. حدّد الرابط وانسخه يدويًا.", reviewed: "تم إرسال تقييم لهذا الطلب بالفعل.", expires: "صالح حتى", whatsapp: "إرسال الرابط عبر واتساب", linkLabel: "رابط التقييم" }
    : { generate: "Get review link", loading: "Preparing link…", copy: "Copy link", copied: "Link copied", copyFailed: "Automatic copying failed. Select and copy the link below.", reviewed: "A review has already been submitted for this order.", expires: "Valid until", whatsapp: "Open WhatsApp message", linkLabel: "Review link" };
  const phone = whatsappPhone(order.phone || "");
  const validPhone = /^\d{8,15}$/.test(phone);
  const message = isArabic
    ? `مرحبًا ${order.customerName}، شكرًا لاختياركم QLeaves. يسعدنا سماع رأيكم عن طلبكم ${order.orderNumber}: ${link?.url ?? ""}`
    : `Hello ${order.customerName}, thank you for choosing QLeaves. We'd love to hear your feedback about order ${order.orderNumber}: ${link?.url ?? ""}`;
  async function generate() {
    setLoading(true); setError(null);
    try { setLink(await adminApi.reviewLink(order.id)); setCopyFailed(false); }
    catch (cause) {
      setLink(null);
      setError(cause instanceof ApiClientError && cause.code === "REVIEW_ALREADY_SUBMITTED" ? t.reviewed : friendlyError(cause, isArabic ? "ar" : "en"));
    } finally { setLoading(false); }
  }
  async function copyLink() {
    if (!link) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(link.url);
      setCopied(true); setCopyFailed(false);
    } catch { setCopied(false); setCopyFailed(true); }
  }
  return <section className="admin-order-delivery" data-testid="review-link-control">
    {!link ? <button type="button" className="admin-order-extras__button" onClick={() => void generate()} disabled={loading}>{loading ? t.loading : t.generate}</button> : <>
      <p>{t.expires}: {new Intl.DateTimeFormat(isArabic ? "ar-QA" : "en-GB", { dateStyle: "medium" }).format(new Date(link.expiresAt))}</p>
      <div className="admin-order-delivery__row">
        <button type="button" className="admin-order-extras__button" onClick={() => void copyLink()}>{copied ? t.copied : t.copy}</button>
        {validPhone ? <a className="admin-order-extras__button" href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">{t.whatsapp}</a> : null}
      </div>
      {copyFailed ? <label><span>{t.linkLabel}</span><input readOnly value={link.url} onFocus={(event) => event.currentTarget.select()} /></label> : null}
    </>}
    {error ? <p className="admin-order-extras__error" role="alert">{error}</p> : null}
  </section>;
}

// Plants sold at a starting price: the admin records an additional surcharge per unit on top of the base price.
function PriceConfirmation({ order, isArabic, onSaved }: { order: AdminOrder; isArabic: boolean; onSaved: () => Promise<unknown> }) {
  const lines = order.items.filter((item) => item.priceToConfirm);
  const [surcharges, setSurcharges] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = isArabic
    ? { pending: "أسعار النباتات الخارجية: أدخل الرسوم الإضافية المتفق عليها لكل وحدة", label: (name: string) => `الرسوم الإضافية لكل وحدة نبات: ${name} (ر.ق)`, save: "تأكيد الأسعار", saving: "جارٍ الحفظ…", invalid: "أدخل رسومًا إضافية صحيحة (0 أو أكثر) لكل نبتة", failed: "تعذر حفظ الأسعار", done: "تم تأكيد أسعار النباتات", change: "تغيير" }
    : { pending: "Outdoor plant prices: enter the agreed additional surcharge per unit", label: (name: string) => `Additional surcharge per plant unit: ${name} (QAR)`, save: "Confirm prices", saving: "Saving…", invalid: "Enter a whole surcharge of 0 or more for each plant", failed: "Could not save the prices", done: "Plant prices confirmed", change: "Change" };
  const save = useMutation({
    mutationFn: (items: Array<{ orderItemId: string; surchargeQar: number }>) => adminApi.confirmPrices(order.id, items),
    onSuccess: () => { setSurcharges({}); setEditing(false); setError(null); return onSaved(); },
    onError: () => setError(t.failed),
  });

  if (!order.priceConfirmationPending && !editing) {
    return (
      <p className="admin-order-delivery__done">
        {t.done}{" "}
        {order.paymentStatus !== "PAID" ? <button type="button" className="admin-order-extras__button" onClick={() => setEditing(true)}>{t.change}</button> : null}
      </p>
    );
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const items = lines.map((item) => {
      const savedSurcharge = item.priceSurchargeQar ?? 0;
      return { orderItemId: item.id, surchargeQar: Number(surcharges[item.id] ?? savedSurcharge) };
    });
    if (items.some((item) => !Number.isInteger(item.surchargeQar) || item.surchargeQar < 0)) { setError(t.invalid); return; }
    save.mutate(items);
  }

  return (
    <form className="admin-order-delivery" onSubmit={submit} data-testid="price-confirmation-form">
      <p className="admin-order-delivery__note" role="note">{t.pending}</p>
      {lines.map((item) => {
        const savedSurcharge = item.priceSurchargeQar ?? 0;
        const baseUnitPrice = item.unitPriceQar - savedSurcharge;
        const rawValue = surcharges[item.id] ?? String(savedSurcharge);
        const parsed = Number(rawValue);
        const previewSurcharge = Number.isInteger(parsed) && parsed >= 0 ? parsed : savedSurcharge;
        const previewFinal = baseUnitPrice + previewSurcharge;
        return (
          <div className="admin-order-delivery__row" key={item.id}>
            <label>
              <span>{t.label(item.productName)}</span>
              <input type="number" inputMode="numeric" min={0} step={1} value={rawValue} onChange={(event) => setSurcharges((current) => ({ ...current, [item.id]: event.target.value }))} />
            </label>
            <small className="admin-order-delivery__note">
              {isArabic
                ? `الأساس: ${baseUnitPrice} ر.ق + الرسوم الإضافية: ${previewSurcharge} ر.ق = النهائي: ${previewFinal} ر.ق للنبتة`
                : `Base: ${baseUnitPrice} QAR + Surcharge: ${previewSurcharge} QAR = Final: ${previewFinal} QAR per plant`}
            </small>
          </div>
        );
      })}
      <button type="submit" className="admin-order-extras__button" disabled={save.isPending}>{save.isPending ? t.saving : t.save}</button>
      {error ? <p className="admin-order-extras__error" role="alert">{error}</p> : null}
    </form>
  );
}
