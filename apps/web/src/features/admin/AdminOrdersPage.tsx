import { AdminPager, restoreCachedLists, updateCachedLists, useDebounced, type PageSize } from "./admin-list";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { OrderStatusTabs, type StatusTab } from "./OrderStatusTabs";
import { describeDraftChanges, invoiceUrl, whatsappPhone, whatsappText } from "./order-messages";
import { useSiteLanguage } from "../../app/providers";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { OrderDeliveryAndSheet } from "./OrderDeliveryAndSheet";
import { LocationStatusChip, OrderLocation } from "./OrderLocation";
import { deliveryFeeNeedsConfirmation } from "../cart/delivery-rules";
import {
  adminApi,
  type AdminOrder,
  type AdminOrderItem,
  type AdminProduct,
  type EditedOrderLine,
  type OrderPageParams,
} from "./admin-api";

const tabs = [
  { status: "PENDING" },
  { status: "CONFIRMED" },
  { status: "CANCELLED" },
  { status: "DELIVERED" },
] as const;

type OrderTab = (typeof tabs)[number]["status"];

const TAB_TONES: Record<OrderTab, StatusTab<OrderTab>["tone"]> = {
  PENDING: "pending",
  CONFIRMED: "accepted",
  CANCELLED: "declined",
  DELIVERED: "completed",
};

const acceptedStatuses = new Set(["CONFIRMED"]);

function tabForStatus(status: string): OrderTab | null {
  if (acceptedStatuses.has(status)) return "CONFIRMED";
  return tabs.find((tab) => tab.status === status)?.status ?? null;
}

const dateOptions: Intl.DateTimeFormatOptions = {
    timeZone: "Asia/Qatar",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
};
const qatarDateFormats = { en: new Intl.DateTimeFormat("en-GB", dateOptions), ar: new Intl.DateTimeFormat("ar-QA-u-nu-latn", dateOptions) };
const noReplacementProducts: AdminProduct[] = [];
function formatQatarDateTime(value: string, arabic: boolean): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : qatarDateFormats[arabic ? "ar" : "en"].format(date);
}

function paymentMethodLabel(paymentMethod: AdminOrder["paymentMethod"], isArabic: boolean): string {
  return paymentMethod === "FAWRAN" ? (isArabic ? "تحويل بنكي" : "Account Transfer") : (isArabic ? "الدفع عند الاستلام" : "Cash on delivery");
}

function lineUnitPrice(
  item: AdminOrderItem,
  draft: EditedOrderLine,
  products: AdminProduct[],
): number {
  if (draft.productId === item.productId) return item.unitPriceQar;
  return products.find((product) => product.id === draft.productId)?.priceQar ?? item.unitPriceQar;
}

function initialDraft(order: AdminOrder): EditedOrderLine[] {
  return order.items.map((item) => ({
    orderItemId: item.id,
    included: true,
    productId: item.productId,
    quantity: item.quantity,
  }));
}

function OrderCard({
  order,
  products,
  requestProducts,
  productsLoading,
  onStatusChange,
  onPaymentChange,
  onAcceptEdited,
  onEditDeclined,
  onDelete,
  onRestore,
  onArchive,
  archiving,
  acceptingEdited,
}: {
  order: AdminOrder;
  products: AdminProduct[];
  requestProducts: () => void;
  productsLoading: boolean;
  onStatusChange: (id: string, status: string) => void;
  onPaymentChange: (id: string, paymentStatus: string) => void;
  onAcceptEdited: (id: string, items: EditedOrderLine[]) => void;
  onEditDeclined: (id: string, items: EditedOrderLine[]) => void;
  onDelete: (id: string) => void;
  onRestore: (id: string, keepPayment: boolean) => void;
  onArchive: (id: string, archived: boolean) => void;
  archiving: boolean;
  acceptingEdited: boolean;
}) {
  const { content, language, isArabic } = useSiteLanguage();
  const t = isArabic ? { hello: "مرحبًا", regarding: "بخصوص الطلب", accept: "قبول", decline: "رفض", complete: "إكمال", delete: "حذف", payment: "حالة الدفع للطلب", notify: "إشعار عبر واتساب", invoice: "الفاتورة", paid: "مدفوع", notPaid: "غير مدفوع", markPaid: "اضغط لتحديده كمدفوع", markNotPaid: "اضغط لتحديده كغير مدفوع" } : { hello: "Hello", regarding: "regarding order", accept: "Accept", decline: "Decline", complete: "Complete", delete: "Delete", payment: "Payment status for", notify: "Notify on WhatsApp", invoice: "Invoice", paid: "Paid", notPaid: "Not paid", markPaid: "Click to mark as paid", markNotPaid: "Click to mark as not paid" };
  const isPaid = order.paymentStatus === "PAID";
  const isPending = order.status === "PENDING";
  const isDeclined = order.status === "CANCELLED";
  const canEditDeclined = isDeclined && !isPaid && !order.hasFinancialHistory && !order.paymentVerifiedAt && !order.refundRequiredAt && !order.sheetSyncedAt;
  const isAccepted = acceptedStatuses.has(order.status);
  const deliveryPending = order.status !== "CANCELLED" && deliveryFeeNeedsConfirmation(order);
  const canArchive = order.status === "DELIVERED" && isPaid && !order.refundRequiredAt && !deliveryPending;
  const canDelete = !order.hasFinancialHistory && !order.archivedAt && !isPaid && !order.paymentVerifiedAt && !order.refundRequiredAt && (order.status === "CANCELLED" || !order.sheetSyncedAt);
  const canRestore = order.status === "CANCELLED" && !order.sheetSyncedAt && (isPaid ? !!order.refundRequiredAt : !order.paymentVerifiedAt && !order.refundRequiredAt);
  const decline = () => {
    if (!isPaid || window.confirm(isArabic ? "رفض الطلب المدفوع يتطلب متابعة رد المبلغ. هل تريد المتابعة؟" :
      "Declining this paid order records a refund follow-up. Continue?")) onStatusChange(order.id, "CANCELLED");
  };
  const [expanded, setExpanded] = useState(false);
  const [notifyError, setNotifyError] = useState(false);
  const [draft, setDraft] = useState<EditedOrderLine[]>(() => initialDraft(order));
  const itemFingerprint = order.items
    .map((item) => `${item.id}:${item.productId}:${item.quantity}:${item.unitPriceQar}`)
    .join("|");

  useEffect(() => {
    setDraft(initialDraft(order));
    if (!isPending && !canEditDeclined) setExpanded(false);
  }, [itemFingerprint, isPending, canEditDeclined, order.id]);

  const draftById = useMemo(
    () => new Map(draft.map((line) => [line.orderItemId, line])),
    [draft],
  );

  const includedTotal = useMemo(
    () => order.items.reduce((total, item) => {
      const edit = draftById.get(item.id);
      if (!edit?.included) return total;
      return total + lineUnitPrice(item, edit, products) * edit.quantity;
    }, 0),
    [draftById, order.items, products],
  );

  const includedCount = draft.filter((line) => line.included).length;
  const phone = whatsappPhone(order.phone);
  // A pending order's message lists whatever is currently changed in the editor; once accepted it
  // lists the changes the shop saved, and includes the customer's invoice link.
  const draftChanges = isPending ? describeDraftChanges(order.items, draft, products) : [];
  const whatsappMessage = encodeURIComponent(whatsappText({
    order,
    language,
    origin: window.location.origin,
    pending: isPending ? { changes: draftChanges, total: includedTotal } : undefined,
  }));

  function updateDraft(orderItemId: string, patch: Partial<EditedOrderLine>) {
    setDraft((current) => current.map((line) =>
      line.orderItemId === orderItemId ? { ...line, ...patch } : line,
    ));
  }

  return (
    <article className="admin-order-card" data-testid={`order-${order.orderNumber}`}>
      <div className="admin-order-card__header">
        <div className="admin-order-card__who">
          <p className="admin-order-card__ref">
            <span>{order.orderNumber}</span>
            <time dateTime={order.createdAt}>{formatQatarDateTime(order.createdAt, isArabic)}</time>
          </p>
          <h2>{order.customerName}</h2>
          <p className="admin-order-card__contact">
            <a href={`tel:${order.phone}`}>{order.phone}</a>
            {order.email ? <a href={`mailto:${order.email}`}>{order.email}</a> : null}
          </p>
        </div>
        <div className="admin-order-card__total">
          <strong>{order.subtotalQar + order.deliveryFeeQar} QAR{deliveryPending ? (isArabic ? " + التوصيل" : " + delivery") : ""}</strong>
          <span>{paymentMethodLabel(order.paymentMethod, isArabic)}</span>
          {order.transactionReference ? <span>{isArabic ? "مرجع التحويل" : "Transfer reference"}: <bdi>{order.transactionReference}</bdi></span> : null}
          {order.paymentVerifiedAt ? <span>{isArabic ? "تم التحقق بواسطة" : "Verified by"} {order.paymentVerifiedBy} · {new Date(order.paymentVerifiedAt).toLocaleString(language, { timeZone: "Asia/Qatar" })}</span> : null}
        </div>
      </div>

      {order.archivedAt ? <p className="admin-order-note">{isArabic ? "مؤرشف" : "Archived"} · {formatQatarDateTime(order.archivedAt, isArabic)}</p> : null}
      {order.refundRequiredAt ? <p className="admin-order-note admin-order-refund" role="status">{isArabic ? "يتطلب متابعة رد المبلغ" : "Refund follow-up required"}</p> : null}
      <ul className="admin-order-summary-lines">
        {order.items.map((item) => (
          <li key={item.id}>
            <div>
              <span>{item.productName} × {item.quantity}</span>
            </div>
            <strong>{item.unitPriceQar * item.quantity} QAR</strong>
          </li>
        ))}
      </ul>

      <p className="admin-order-address">{order.addressLine1}, {order.area} <LocationStatusChip order={order} isArabic={isArabic} /></p>
      <OrderLocation order={order} isArabic={isArabic} />
      <OrderDeliveryAndSheet order={order} isArabic={isArabic} />
      {order.deliveryNotes ? (
        <p className="admin-order-note"><strong>Customer note:</strong> {order.deliveryNotes}</p>
      ) : null}

      {(isPending || canEditDeclined) && !isPaid ? (
        <div className="admin-order-options">
          <button
            type="button"
            className="admin-order-expand"
            aria-expanded={expanded}
            onClick={() => { if (!expanded) requestProducts(); setExpanded(current => !current); }}
          >
            <span>{isArabic ? (expanded ? "إخفاء خيارات الطلب" : "خيارات الطلب") : (expanded ? "Hide order options" : "Order options")}</span>
            <span aria-hidden="true" className={expanded ? "admin-order-expand__icon is-open" : "admin-order-expand__icon"} />
          </button>

          {expanded ? (
            <div className="admin-order-editor">
              <div className="admin-order-editor__heading">
                <div>
                  <p className="eyebrow">Pending order editor</p>
                  <h3>Choose exactly what can be fulfilled</h3>
                </div>
                <div>
                  <span>Included total</span>
                  <strong>{includedTotal} QAR</strong>
                </div>
              </div>

              {productsLoading ? <p role="status">{isArabic ? "جارٍ تحميل النباتات البديلة…" : "Loading replacement plants…"}</p> : null}
              <div className="admin-order-editor__lines">
                {order.items.map((item) => {
                  const edit = draftById.get(item.id) ?? {
                    orderItemId: item.id,
                    included: true,
                    productId: item.productId,
                    quantity: item.quantity,
                  };
                  const replacementOptions = products.filter((product) =>
                    product.id === item.productId
                    || product.id === edit.productId
                    || (product.published !== false && product.priceQar > 0),
                  );
                  const selectedProduct = products.find((product) => product.id === edit.productId);
                  const price = lineUnitPrice(item, edit, products);
                  return (
                    <div
                      key={item.id}
                      className={edit.included
                        ? "admin-order-edit-line"
                        : "admin-order-edit-line is-omitted"}
                    >
                      <div className="admin-order-edit-line__top">
                        <div>
                          <strong>{item.productName}</strong>
                          <span>{item.sku}</span>
                        </div>
                        <button
                          type="button"
                          className={edit.included
                            ? "admin-line-toggle is-included"
                            : "admin-line-toggle is-omitted"}
                          onClick={() => updateDraft(item.id, { included: !edit.included })}
                        >
                          {edit.included ? "Include" : "Omit"}
                        </button>
                      </div>

                      <label>
                        <span>Swap item</span>
                        <select
                          value={edit.productId}
                          disabled={!edit.included || productsLoading}
                          onChange={(event) => updateDraft(item.id, {
                            productId: event.target.value,
                          })}
                        >
                          {!replacementOptions.some(product => product.id === item.productId) ? <option value={item.productId}>{item.productName} · {item.unitPriceQar} QAR</option> : null}
                          {replacementOptions.map((product) => (
                            <option key={product.id} value={product.id}>
                              {product.name} · {product.priceQar} QAR
                            </option>
                          ))}
                        </select>
                      </label>

                      <div className="admin-order-edit-line__bottom">
                        <div className="admin-quantity-control" aria-label={`Quantity for ${item.productName}`}>
                          <button
                            type="button"
                            aria-label={`Decrease ${item.productName} quantity`}
                            disabled={!edit.included || edit.quantity <= 1}
                            onClick={() => updateDraft(item.id, {
                              quantity: Math.max(1, edit.quantity - 1),
                            })}
                          >
                            −
                          </button>
                          <span>{edit.quantity}</span>
                          <button
                            type="button"
                            aria-label={`Increase ${item.productName} quantity`}
                            disabled={!edit.included}
                            onClick={() => updateDraft(item.id, {
                              quantity: Math.min(100, edit.quantity + 1),
                            })}
                          >
                            +
                          </button>
                        </div>
                        <div className="admin-order-edit-line__price">
                          {edit.productId !== item.productId && selectedProduct ? (
                            <span>Replacement price</span>
                          ) : (
                            <span>Order price</span>
                          )}
                          <strong>{price * edit.quantity} QAR</strong>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <p className="admin-order-editor__hint">
                {isDeclined
                  ? (isArabic ? "احفظ تعديلات الطلب المرفوض دون تغيير حالته." : "Save declined-order edits without changing its status.")
                  : (isArabic ? "راجع تفاصيل الطلب قبل قبوله." : "Review the order details before accepting it.")}
              </p>

              <button
                type="button"
                className="primary-button"
                disabled={includedCount === 0 || acceptingEdited || isPaid}
                onClick={() => isDeclined ? onEditDeclined(order.id, draft) : onAcceptEdited(order.id, draft)}
              >
                {acceptingEdited ? (isArabic ? "جارٍ الحفظ…" : "Saving…") : isDeclined ? (isArabic ? "حفظ تعديلات الطلب المرفوض" : "Save declined order edits") : `Accept included items · ${includedTotal} QAR`}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="admin-actions admin-order-actions">
        {isPending ? (
          <>
            <button
              type="button"
              className="primary-button"
              disabled={Boolean(order.priceConfirmationPending)}
              onClick={() => onStatusChange(order.id, "CONFIRMED")}
            >
              {expanded && !isPaid ? (isArabic ? "قبول الطلب بالكامل" : "Accept full order") : t.accept}
            </button>
            {order.priceConfirmationPending ? <p className="admin-order-note">{isArabic ? "أكد الرسوم الإضافية للنباتات الخارجية قبل قبول الطلب." : "Confirm the outdoor plant price before accepting this order."}</p> : null}
            <button
              type="button"
              className="primary-button primary-button--secondary"
              onClick={decline}
            >
              {t.decline}
            </button>
          </>
        ) : null}

        {isAccepted ? (() => {
          const deliveryBlockedByPrices = Boolean(order.priceConfirmationPending) || order.items.some((item) => item.priceToConfirm && !item.priceConfirmedAt);
          const deliveryBlockedByFee = deliveryPending;
          return (
            <>
              <button type="button" className="primary-button primary-button--secondary" onClick={() => onStatusChange(order.id, "PENDING")}>{isArabic ? "إعادة إلى المعلق" : "Back to Pending"}</button>
              <button
                type="button"
                className="primary-button"
                disabled={deliveryBlockedByPrices || deliveryBlockedByFee}
                title={deliveryBlockedByPrices ? (isArabic ? "أكد الرسوم الإضافية للنباتات الخارجية أولاً" : "Confirm outdoor plant surcharges first") : deliveryBlockedByFee ? (isArabic ? "أكد رسوم التوصيل أولاً" : "Confirm delivery charge first") : undefined}
                onClick={() => onStatusChange(order.id, "DELIVERED")}
              >{isArabic ? "تحديد الطلب كمُسلَّم" : "Mark delivered"}</button>
              {deliveryBlockedByPrices ? (
                <p className="admin-order-note">
                  {isArabic ? "أكد الرسوم الإضافية للنباتات الخارجية قبل تحديد الطلب كمُسلَّم." : "Confirm all outdoor plant surcharges before marking this order delivered."}
                </p>
              ) : null}
              {deliveryBlockedByFee ? (
                <p className="admin-order-note">
                  {isArabic ? "أكد رسوم التوصيل قبل تحديد الطلب كمُسلَّم." : "Confirm the delivery charge before marking this order delivered."}
                </p>
              ) : null}
            </>
          );
        })() : null}

        {canRestore ? (
          <button type="button" className="primary-button primary-button--secondary"
            onClick={() => { if (window.confirm(isPaid
              ? (isArabic ? "هل المبلغ لا يزال مستلمًا ولم يُرد للعميل؟ ستتم إعادة الطلب مع إبقاء الدفع وإلغاء متابعة الاسترداد." : "Only continue if the payment is still held and no refund has been issued. Restore the order, keep its payment and withdraw the refund follow-up?")
              : (isArabic ? "إعادة الطلب إلى المعلق؟" : "Restore this order to Pending?"))) onRestore(order.id, isPaid); }}>
            {isArabic ? "إعادة إلى المعلق" : "Restore to Pending"}
          </button>
        ) : null}
        {order.status === "DELIVERED" && !order.archivedAt ? (
          <button type="button" className="primary-button primary-button--secondary" onClick={() => {
            if (window.confirm(isArabic ? "إعادة الطلب إلى المعلق؟ يبقى الدفع مسجلاً وتُحدّث المبيعات وجدول البيانات." : "Return this delivered order to Pending? Payment is retained; completed sales and Google Sheets will be reconciled.")) onStatusChange(order.id, "PENDING");
          }}>{isArabic ? "إعادة إلى المعلق" : "Back to Pending"}</button>
        ) : null}
        {canArchive ? (
          <button type="button" className="primary-button primary-button--secondary" disabled={archiving}
            onClick={() => onArchive(order.id, !order.archivedAt)}>
            {order.archivedAt ? (isArabic ? "إلغاء الأرشفة" : "Unarchive") : (isArabic ? "أرشفة" : "Archive")}
          </button>
        ) : null}
        {(order.status === "CANCELLED" || order.status === "DELIVERED") && !order.archivedAt ? (
          <button
            type="button"
            className="primary-button primary-button--danger"
            disabled={!canDelete}
            title={!canDelete ? (isArabic ? "يُحتفظ بالطلبات ذات السجلات المالية" : "Orders with payment or accounting history are retained") : undefined}
            onClick={() => onDelete(order.id)}
          >
            {t.delete}
          </button>
        ) : null}
        {(order.status === "CANCELLED" || order.status === "DELIVERED") && !canDelete ? <p className="admin-order-retention">{order.status === "CANCELLED" && order.hasFinancialHistory && !isPaid && !order.paymentVerifiedAt && !order.refundRequiredAt && !order.archivedAt
          ? (isArabic ? "لا يمكن الحذف حتى يكتمل تحديث جدول Google." : "Can be deleted once the Google Sheet update finishes.")
          : (isArabic ? "يُحتفظ بهذا الطلب لحفظ السجل المالي." : "Retained for payment and accounting history.")}</p> : null}

        <button
          type="button"
          className={`admin-product-status-pill admin-product-status-pill--${isPaid ? "published" : "draft"}`}
          aria-pressed={isPaid}
          disabled={order.status === "CANCELLED" || Boolean(order.archivedAt) || (!isPaid && (deliveryPending || order.priceConfirmationPending))}
          aria-label={`${t.payment} ${order.orderNumber}: ${isPaid ? t.paid : t.notPaid}`}
          title={!isPaid && order.priceConfirmationPending ? (isArabic ? "أكد أسعار النباتات أولاً" : "Confirm plant prices first") : !isPaid && deliveryPending ? (isArabic ? "أكد رسوم التوصيل أولاً" : "Confirm delivery charge first") : isPaid ? t.markNotPaid : t.markPaid}
          onClick={() => {
            if (isPaid && !window.confirm(isArabic ? "هل تريد تصحيح حالة الدفع إلى غير مدفوع؟ هذا لا يرد أي مبلغ." : "Correct the payment record to Not paid? This does not issue a refund. Sales and Google Sheets will be reconciled.")) return;
            onPaymentChange(order.id, isPaid ? "PENDING" : "PAID");
          }}
        >{isPaid ? t.paid : t.notPaid}</button>

        <a
          href={`https://wa.me/${phone}?text=${whatsappMessage}`}
          target="_blank"
          rel="noreferrer"
          className="primary-button primary-button--secondary"
          onClick={async (event) => {
            event.preventDefault();
            setNotifyError(false);
            const chat = window.open("about:blank", "_blank");
            if (chat) chat.opener = null;
            try {
              const current = await adminApi.order(order.id);
              const currentPhone = whatsappPhone(current.phone);
              if (!currentPhone) throw new Error("Missing phone");
              let message = whatsappText({ order: current, language, origin: window.location.origin });
              if (current.paymentMethod === "FAWRAN" && current.paymentStatus === "PENDING" &&
                  !deliveryFeeNeedsConfirmation(current) && !current.priceConfirmationPending && current.status !== "CANCELLED" &&
                  current.status !== "DELIVERED" && !current.transactionReference) {
                const recipient = (await adminApi.storefrontSettings()).fawran;
                if (recipient) {
                  const link = invoiceUrl(current, window.location.origin);
                  message += isArabic
                    ? `\nتم تأكيد الإجمالي. يمكنك التحويل إلى ${recipient.name} (${recipient.identifier}) وإرسال المرجع عبر ${link}.`
                    : `\nThe final total is confirmed. You can transfer to ${recipient.name} (${recipient.identifier}) by account transfer and submit the reference at ${link}.`;
                }
              }
              const url = `https://wa.me/${currentPhone}?text=${encodeURIComponent(message)}`;
              if (chat) chat.location.replace(url);
              else window.location.assign(url);
            } catch {
              chat?.close();
              setNotifyError(true);
            }
          }}
        >
          {t.notify}
        </a>
        {notifyError ? <p role="alert">{isArabic ? "تعذر تحميل بيانات الطلب الحالية." : "Could not load the current order for WhatsApp."}</p> : null}

        {order.status !== "CANCELLED" ? (
          <Link to={`/admin/invoices/${order.id}`} className="primary-button primary-button--secondary">{t.invoice}</Link>
        ) : null}
      </div>
    </article>
  );
}

export function AdminOrdersPage() {
  const { content, isArabic } = useSiteLanguage();
  const t = isArabic ? { pending: "معلق", accepted: "مؤكد", declined: "مرفوض", completed: "تم التوصيل", status: "حالة الطلب", loading: "جارٍ تحميل الطلبات…", loadError: "تعذر تحميل الطلبات.", deleteOrder: (number: string) => `هل تريد حذف الطلب ${number}؟ لا يمكن التراجع.` } : { pending: "Pending", accepted: "Confirmed", declined: "Declined", completed: "Delivered", status: "Order status", loading: "Loading orders…", loadError: "Could not load orders.", deleteOrder: (number: string) => `Delete order ${number}? This cannot be undone.` };
  const listCopy = isArabic
    ? { search: "البحث", placeholder: "رقم الطلب أو الاسم أو الهاتف…", sort: "الترتيب", sorts: { newest: "الأحدث أولًا", oldest: "الأقدم أولًا", "total-desc": "الأعلى قيمة" }, empty: "لا توجد طلبات هنا." }
    : { search: "Search", placeholder: "Order number, name or phone…", sort: "Sort", sorts: { newest: "Newest first", oldest: "Oldest first", "total-desc": "Highest total" }, empty: "No orders here." };
  const tabLabels: Record<(typeof tabs)[number]["status"], string> = { PENDING: t.pending, CONFIRMED: t.accepted, CANCELLED: t.declined, DELIVERED: t.completed };
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<(typeof tabs)[number]["status"]>("PENDING");
  const [clearMessage, setClearMessage] = useState("");
  const [showArchive, setShowArchive] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(25);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<NonNullable<OrderPageParams["sort"]>>("newest");
  const q = useDebounced(search.trim());
  useEffect(() => { setPage(1); }, [activeTab, q, sort, pageSize, showArchive]);
  // One page of one tab at a time from the server, with every tab's count; the old page stays while the next loads.
  const params: OrderPageParams = { page, pageSize, tab: activeTab, q: q || undefined, sort, ...(activeTab === "DELIVERED" && showArchive ? { archive: "archived" as const } : {}) };
  const orders = useQuery({ queryKey: ["admin", "orders", "page", params], queryFn: () => adminApi.ordersPage(params), placeholderData: keepPreviousData });
  const [productsRequested, setProductsRequested] = useState(false);
  const products = useQuery({ queryKey: ["admin", "products"], queryFn: adminApi.products, enabled: productsRequested });

  function reconcileCommerceData() {
    queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
    queryClient.invalidateQueries({ queryKey: ["admin", "products"] });
    queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
    queryClient.invalidateQueries({ queryKey: ["admin", "sales"] });
    queryClient.invalidateQueries({ queryKey: ["admin", "invoices"] });
    queryClient.invalidateQueries({ queryKey: ["products"] });
    queryClient.invalidateQueries({ queryKey: ["product"] });
    queryClient.invalidateQueries({ queryKey: ["catalog-filters"] });
  }

  const [actionNotice, setActionNotice] = useState("");
  const update = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      adminApi.updateOrderStatus(id, status),
    onMutate: async ({ id, status }) => {
      setActionNotice("");
      await queryClient.cancelQueries({ queryKey: ["admin", "orders"] });
      const previous = updateCachedLists<AdminOrder>(queryClient, ["admin", "orders"], (current) =>
        current.map((order) => order.id === id ? { ...order, status } : order),
      );
      return { previous };
    },
    onError: (_, __, context) => {
      restoreCachedLists(queryClient, context?.previous);
    },
    onSuccess: () => setActionNotice(isArabic ? "تم تحديث حالة الطلب" : "Order status updated"),
    onSettled: reconcileCommerceData,
  });

  const acceptEdited = useMutation({
    mutationFn: ({ id, items }: { id: string; items: EditedOrderLine[] }) =>
      adminApi.acceptEditedOrder(id, items),
    onMutate: () => { setActionNotice(""); },
    onSuccess: (updated) => {
      updateCachedLists<AdminOrder>(queryClient, ["admin", "orders"], (current) =>
        current.map((order) => order.id === updated.id ? updated : order),
      );
      setActionNotice(updated.status === "PENDING"
        ? (isArabic ? "حُفظت التعديلات. أكد سعر النبات الخارجي ثم اقبل الطلب." : "Changes saved. Confirm the outdoor plant price, then accept the order.")
        : (isArabic ? "تم حفظ تعديل الطلب" : "Order edits saved"));
    },
    onSettled: reconcileCommerceData,
  });

  const editDeclined = useMutation({
    mutationFn: ({ id, items }: { id: string; items: EditedOrderLine[] }) =>
      adminApi.editDeclinedOrder(id, items),
    onMutate: () => { setActionNotice(""); },
    onSuccess: (updated) => {
      updateCachedLists<AdminOrder>(queryClient, ["admin", "orders"], (current) =>
        current.map((order) => order.id === updated.id ? updated : order),
      );
      setActionNotice(isArabic ? "حُفظت تعديلات الطلب المرفوض دون تغيير حالته" : "Declined-order edits saved; status remains declined");
    },
    onSettled: reconcileCommerceData,
  });

  const updatePayment = useMutation({
    mutationFn: ({ id, paymentStatus }: { id: string; paymentStatus: string }) =>
      adminApi.updatePaymentStatus(id, paymentStatus),
    onMutate: () => { setActionNotice(""); },
    onSuccess: (updated) => {
      updateCachedLists<AdminOrder>(queryClient, ["admin", "orders"], (current) =>
        current.map((order) => order.id === updated.id ? updated : order),
      );
      setActionNotice(isArabic ? "تم تحديث سجل حالة الدفع" : "Payment status record updated");
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "sales"] });
    queryClient.invalidateQueries({ queryKey: ["admin", "invoices"] });
    },
  });

  const deleteOrder = useMutation({
    mutationFn: adminApi.deleteOrder,
    onMutate: async (id: string) => {
      setActionNotice("");
      await queryClient.cancelQueries({ queryKey: ["admin", "orders"] });
      const previous = updateCachedLists<AdminOrder>(queryClient, ["admin", "orders"], (current) =>
        current.filter((order) => order.id !== id),
      );
      return { previous };
    },
    onError: (_, __, context) => {
      restoreCachedLists(queryClient, context?.previous);
    },
    onSuccess: () => setActionNotice(isArabic ? "تم حذف الطلب" : "Order deleted"),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "sales"] });
    queryClient.invalidateQueries({ queryKey: ["admin", "invoices"] });
    },
  });

  // A status change can move an order to another tab after the server answers; until then it stays in place.
  const filteredOrders = useMemo(() => (orders.data?.items ?? []).filter(order => Boolean(order.archivedAt) === (activeTab === "DELIVERED" && showArchive)), [orders.data, activeTab, showArchive]);
  const archiveOrder = useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) => adminApi.setOrderArchived(id, archived),
    onMutate: () => { setActionNotice(""); },
    onSuccess: (_updated, { archived }) => { setPage(1); setActionNotice(archived ? (isArabic ? "تمت أرشفة الطلب" : "Order archived") : (isArabic ? "تم إلغاء أرشفة الطلب" : "Order unarchived")); },
    onSettled: () => { queryClient.invalidateQueries({ queryKey: ["admin", "orders"] }); queryClient.invalidateQueries({ queryKey: ["admin", "invoices"] }); },
  });

  const restoreOrder = useMutation({ mutationFn: ({ id, keepPayment }: { id: string; keepPayment: boolean }) => adminApi.restoreOrder(id, keepPayment), onMutate: () => { setActionNotice(""); }, onSuccess: () => setActionNotice(isArabic ? "تمت استعادة الطلب" : "Order restored"), onSettled: reconcileCommerceData });
  const deleteVisibleOrders = useMutation({
    mutationFn: async (tab: "CANCELLED" | "DELIVERED") => {
      setClearMessage(""); setActionNotice("");
      const { count } = await adminApi.orderClearCount(tab);
      if (!count) {
        setClearMessage(isArabic ? "لا توجد طلبات مؤهلة للحذف. تبقى السجلات المالية والمزامنة محفوظة." : "No orders are eligible for deletion. Payment and synced accounting records are protected.");
        return null;
      }
      const accepted = window.confirm(isArabic
        ? `حذف ${count} طلبات مؤهلة نهائيًا؟ تُستثنى الطلبات ذات السجلات المالية أو الدفعات.`
        : `Permanently delete ${count} eligible orders? Orders with payments or accounting records are kept.`);
      return accepted ? adminApi.clearOrderTab(tab, count) : null;
    },
    onSuccess: result => { if (result) setActionNotice(isArabic ? `تم حذف ${result.deleted} طلبات` : `${result.deleted} orders deleted`); },
    onSettled: reconcileCommerceData,
  });

  function handleDelete(order: AdminOrder) {
    if (window.confirm(t.deleteOrder(order.orderNumber))) {
      deleteOrder.mutate(order.id);
    }
  }

  const canClearTab = activeTab === "CANCELLED" || (activeTab === "DELIVERED" && !showArchive);
  const activeLabel = tabLabels[activeTab];
  const mutationError =
    update.error
    ?? acceptEdited.error
    ?? editDeclined.error
    ?? updatePayment.error
    ?? deleteOrder.error
    ?? archiveOrder.error
    ?? restoreOrder.error
    ?? deleteVisibleOrders.error;

  return (
    <section className="page-shell admin-page" data-testid="admin-orders-page">
      <div className="page-shell__header">
        <p className="eyebrow">{content.admin.orders}</p>
        <h1>{content.admin.orders}</h1>
      </div>

      {mutationError ? (
        <div className="admin-error-banner" role="alert">
          <span>{mutationError.message}</span>
          <button
            type="button"
            onClick={() => {
              update.reset();
              acceptEdited.reset();
              editDeclined.reset();
              updatePayment.reset();
              deleteOrder.reset();
              restoreOrder.reset();
              archiveOrder.reset();
              deleteVisibleOrders.reset();
            }}
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {actionNotice && !mutationError && ![update, acceptEdited, editDeclined, updatePayment, archiveOrder, restoreOrder, deleteOrder, deleteVisibleOrders].some(mutation => mutation.isPending) ? <p role="status" className="admin-product-save-status">{actionNotice} <button type="button" onClick={() => setActionNotice("")}>{isArabic ? "إغلاق" : "Dismiss notice"}</button></p> : null}
      <div className="admin-order-toolbar">
        <OrderStatusTabs
          label={t.status}
          panelId="admin-order-panel"
          active={activeTab}
          onChange={(tab) => { setClearMessage(""); setShowArchive(false); setActiveTab(tab); }}
          tabs={tabs.map((tab) => ({
            value: tab.status,
            label: tabLabels[tab.status],
            count: orders.data?.counts?.[tab.status] ?? 0,
            tone: TAB_TONES[tab.status],
          }))}
        />

        {activeTab === "DELIVERED" ? (
          <button type="button" className="primary-button primary-button--secondary" aria-pressed={showArchive}
            onClick={() => { setPage(1); setClearMessage(""); setShowArchive(current => !current); }}>
            {showArchive ? (isArabic ? "عرض الطلبات المسلّمة" : "Show delivered") : (isArabic ? "عرض الأرشيف" : "View archive")}
          </button>
        ) : null}
        {canClearTab ? (
          <button
            type="button"
            className="primary-button primary-button--secondary admin-delete-all"
            disabled={!(orders.data?.counts?.[activeTab] ?? 0) || deleteVisibleOrders.isPending}
            onClick={() => {
              if (activeTab === "CANCELLED" || activeTab === "DELIVERED") deleteVisibleOrders.mutate(activeTab);
            }}
          >
            {deleteVisibleOrders.isPending ? "Clearing…" : `Clear ${activeLabel}`}
          </button>
        ) : null}
      </div>

      {activeTab === "DELIVERED" && showArchive ? <p className="admin-state">{isArabic ? "تبقى الطلبات المؤرشفة في الفواتير والمبيعات وجداول البيانات." : "Archived orders remain in invoices, sales and Google Sheets."}</p> : null}
      {canClearTab && clearMessage ? <p role="status" className="admin-state">{clearMessage}</p> : null}
      <div className="admin-order-filters">
        <label className="admin-order-filters__search">
          <span>{listCopy.search}</span>
          <input type="search" value={search} placeholder={listCopy.placeholder} onChange={(event) => setSearch(event.target.value)} />
        </label>
        <label>
          <span>{listCopy.sort}</span>
          <select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)}>
            {(Object.keys(listCopy.sorts) as Array<keyof typeof listCopy.sorts>).map((key) => <option key={key} value={key}>{listCopy.sorts[key]}</option>)}
          </select>
        </label>
      </div>

      <div id="admin-order-panel" role="tabpanel" aria-labelledby={`admin-order-panel-tab-${activeTab}`} className="admin-order-panel">
      {orders.isPending ? <p className="admin-state" role="status">{t.loading}</p> : null}
      {orders.isError ? <p className="admin-state" role="alert">{t.loadError}</p> : null}
      {productsRequested && products.isError ? (
        <p role="alert">{isArabic ? "تعذر تحميل النباتات البديلة. لا تزال إجراءات الطلب الكامل متاحة." : "Replacement plants could not be loaded. Full-order actions are still available."} <button type="button" onClick={() => void products.refetch()}>{isArabic ? "إعادة المحاولة" : "Retry"}</button></p>
      ) : null}


      <div className="admin-order-list">
        {filteredOrders.map((order) => (
          <OrderCard
            key={order.id}
            order={order}
            products={products.data ?? noReplacementProducts}
            requestProducts={() => setProductsRequested(true)}
            productsLoading={productsRequested && products.isPending}
            onStatusChange={(id, status) => update.mutate({ id, status })}
            onPaymentChange={(id, paymentStatus) =>
              updatePayment.mutate({ id, paymentStatus })}
            onAcceptEdited={(id, items) => acceptEdited.mutate({ id, items })}
            onEditDeclined={(id, items) => editDeclined.mutate({ id, items })}
            onRestore={(id, keepPayment) => restoreOrder.mutate({ id, keepPayment })}
            onArchive={(id, archived) => archiveOrder.mutate({ id, archived })}
            archiving={archiveOrder.isPending}
            acceptingEdited={
              (acceptEdited.isPending || editDeclined.isPending) && (acceptEdited.variables?.id === order.id || editDeclined.variables?.id === order.id)
            }
            onDelete={(id) => {
              const selected = filteredOrders.find((item) => item.id === id);
              if (selected) handleDelete(selected);
            }}
          />
        ))}
      </div>
      {orders.isSuccess && filteredOrders.length === 0 ? <p className="admin-empty">{listCopy.empty}</p> : null}
      {orders.data ? (
        <AdminPager page={orders.data.page} pageSize={orders.data.pageSize} totalItems={orders.data.totalItems} totalPages={orders.data.totalPages}
          isArabic={isArabic} busy={orders.isFetching} onPage={(next) => { setPage(next); window.scrollTo({ top: 0, behavior: "smooth" }); }} onPageSize={setPageSize} />
      ) : null}
      </div>
    </section>
  );
}
