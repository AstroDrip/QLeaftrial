import { AdminPager, restoreCachedLists, updateCachedLists, useDebounced, type PageSize } from "./admin-list";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { OrderStatusTabs, type StatusTab } from "./OrderStatusTabs";
import { describeDraftChanges, invoiceUrl, whatsappPhone, whatsappText } from "./order-messages";
import { OrderStock } from "./OrderStock";
import { useSiteLanguage } from "../../app/providers";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { OrderDeliveryAndSheet } from "./OrderDeliveryAndSheet";
import { LocationStatusChip, OrderLocation } from "./OrderLocation";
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

// Preparing and out-for-delivery orders are still accepted orders, so they share
// the Accepted tab instead of disappearing from every tab.
const acceptedStatuses = new Set(["CONFIRMED", "PREPARING", "OUT_FOR_DELIVERY"]);

function tabForStatus(status: string): OrderTab | null {
  if (acceptedStatuses.has(status)) return "CONFIRMED";
  return tabs.find((tab) => tab.status === status)?.status ?? null;
}

function formatQatarDateTime(value: string, arabic: boolean): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(arabic ? "ar-QA-u-nu-latn" : "en-GB", {
    timeZone: "Asia/Qatar",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

function paymentMethodLabel(paymentMethod: AdminOrder["paymentMethod"]): string {
  return paymentMethod === "FAWRAN" ? "Fawran" : paymentMethod === "COD" ? "Cash on delivery" : "Payment link";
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
  onStatusChange,
  onPaymentChange,
  onAcceptEdited,
  onDelete,
  onRestore,
  acceptingEdited,
}: {
  order: AdminOrder;
  products: AdminProduct[];
  onStatusChange: (id: string, status: string) => void;
  onPaymentChange: (id: string, paymentStatus: string) => void;
  onAcceptEdited: (id: string, items: EditedOrderLine[]) => void;
  onDelete: (id: string) => void;
  onRestore: (id: string) => void;
  acceptingEdited: boolean;
}) {
  const { content, language, isArabic } = useSiteLanguage();
  const stageLabels: Record<string, string> = { PREPARING: content.order.statusPreparing, OUT_FOR_DELIVERY: content.order.statusOutForDelivery };
  const t = isArabic ? { hello: "مرحبًا", regarding: "بخصوص الطلب", accept: "قبول", decline: "رفض", complete: "إكمال", delete: "حذف", payment: "حالة الدفع للطلب", notify: "إشعار عبر واتساب", invoice: "الفاتورة", paid: "مدفوع", notPaid: "غير مدفوع", markPaid: "اضغط لتحديده كمدفوع", markNotPaid: "اضغط لتحديده كغير مدفوع" } : { hello: "Hello", regarding: "regarding order", accept: "Accept", decline: "Decline", complete: "Complete", delete: "Delete", payment: "Payment status for", notify: "Notify on WhatsApp", invoice: "Invoice", paid: "Paid", notPaid: "Not paid", markPaid: "Click to mark as paid", markNotPaid: "Click to mark as not paid" };
  const isPaid = order.paymentStatus === "PAID";
  const isPending = order.status === "PENDING";
  const isAccepted = acceptedStatuses.has(order.status);
  const canDelete = !isPaid && !order.paymentVerifiedAt && !order.refundRequiredAt && !order.sheetSyncedAt;
  const hasShortage = order.items.some((item) => (item.shortageQuantity ?? 0) > 0);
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
    if (!isPending) setExpanded(false);
  }, [itemFingerprint, isPending, order.id]);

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
            {stageLabels[order.status] ? <span className="status-pill">{stageLabels[order.status]}</span> : null}
          </p>
          <h2>{order.customerName}</h2>
          <p className="admin-order-card__contact">
            <a href={`tel:${order.phone}`}>{order.phone}</a>
            <a href={`mailto:${order.email}`}>{order.email}</a>
          </p>
        </div>
        <div className="admin-order-card__total">
          <strong>{order.subtotalQar + order.deliveryFeeQar} QAR{order.deliveryChargePending ? (isArabic ? " + التوصيل" : " + delivery") : ""}</strong>
          <span>{paymentMethodLabel(order.paymentMethod)}</span>
          {order.transactionReference ? <span>{isArabic ? "مرجع التحويل" : "Transfer reference"}: <bdi>{order.transactionReference}</bdi></span> : null}
          {order.paymentVerifiedAt ? <span>{isArabic ? "تم التحقق بواسطة" : "Verified by"} {order.paymentVerifiedBy} · {new Date(order.paymentVerifiedAt).toLocaleString(language, { timeZone: "Asia/Qatar" })}</span> : null}
          {order.refundRequiredAt ? <strong>{isArabic ? "يتطلب متابعة رد المبلغ" : "Refund follow-up required"}</strong> : null}
        </div>
      </div>

      <ul className="admin-order-summary-lines">
        {order.items.map((item) => (
          <li key={item.id}>
            <div>
              <span>{item.productName} × {item.quantity}</span>
              <OrderStock orderId={order.id} item={item} isArabic={isArabic} canAllocate={order.status === "CONFIRMED" || order.status === "PREPARING"} />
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

      {isPending ? (
        <div className="admin-order-options">
          <button
            type="button"
            className="admin-order-expand"
            aria-expanded={expanded}
            onClick={() => setExpanded((current) => !current)}
          >
            <span>{expanded ? "Hide order options" : "Order options"}</span>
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
                          disabled={!edit.included}
                          onChange={(event) => updateDraft(item.id, {
                            productId: event.target.value,
                          })}
                        >
                          {replacementOptions.map((product) => (
                            <option key={product.id} value={product.id}>
                              {product.name} · {product.priceQar} QAR · {product.stock} available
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
                {isArabic ? "يُحجز المخزون المتوفر عند القبول. تظهر الكميات المتبقية للتوفير." :
                  "Acceptance reserves the stock on hand and records any units still to source."}
              </p>

              <button
                type="button"
                className="primary-button"
                disabled={includedCount === 0 || acceptingEdited || isPaid}
                onClick={() => onAcceptEdited(order.id, draft)}
              >
                {acceptingEdited ? "Accepting…" : `Accept included items · ${includedTotal} QAR`}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="admin-actions">
        {isPending ? (
          <>
            <button
              type="button"
              className="primary-button"
              onClick={() => onStatusChange(order.id, "CONFIRMED")}
            >
              {expanded ? (isArabic ? "قبول الطلب بالكامل" : "Accept full order") : t.accept}
            </button>
            <button
              type="button"
              className="primary-button primary-button--secondary"
              onClick={decline}
            >
              {t.decline}
            </button>
          </>
        ) : null}

        {isAccepted ? (
          <>
            {order.status === "CONFIRMED" ? <button type="button" className="primary-button primary-button--secondary"
              onClick={() => onStatusChange(order.id, "PREPARING")}>{isArabic ? "البدء بالتحضير" : "Start preparing"}</button> : null}
            {order.status !== "OUT_FOR_DELIVERY" ? <button type="button" className="primary-button primary-button--secondary" disabled={hasShortage}
              onClick={() => onStatusChange(order.id, "OUT_FOR_DELIVERY")}>{isArabic ? "خرج للتوصيل" : "Out for delivery"}</button> : null}
            <button
              type="button"
              className="primary-button"
              disabled={hasShortage}
              onClick={() => onStatusChange(order.id, "DELIVERED")}
            >
              {t.complete}
            </button>
            <button
              type="button"
              className="primary-button primary-button--secondary"
              onClick={decline}
            >
              {t.decline}
            </button>
          </>
        ) : null}

        {order.status === "CANCELLED" && canDelete ? (
          <button type="button" className="primary-button primary-button--secondary"
            onClick={() => { if (window.confirm(isArabic ? "إعادة الطلب إلى المعلق؟" : "Restore this order to Pending?")) onRestore(order.id); }}>
            {isArabic ? "إعادة إلى المعلق" : "Restore to Pending"}
          </button>
        ) : null}
        {(order.status === "CANCELLED" || order.status === "DELIVERED") && canDelete ? (
          <button
            type="button"
            className="primary-button primary-button--danger"
            onClick={() => onDelete(order.id)}
          >
            {t.delete}
          </button>
        ) : null}

        {order.paymentMethod === "FAWRAN" ? (
          <>
            <span>{isPaid ? t.paid : order.paymentStatus === "FAILED" ? (isArabic ? "مرفوض" : "Rejected") :
              order.transactionReference ? (isArabic ? "بانتظار التحقق" : "Pending verification") : t.notPaid}</span>
            {!isPaid && order.status !== "CANCELLED" ? (
              <>
                <button type="button" className="primary-button" disabled={order.deliveryChargePending}
                  onClick={() => onPaymentChange(order.id, "PAID")}>{isArabic ? "تأكيد استلام التحويل" : "Confirm payment received"}</button>
                {order.paymentStatus !== "FAILED" ? <button type="button" className="primary-button primary-button--secondary"
                  onClick={() => onPaymentChange(order.id, "FAILED")}>{isArabic ? "لم يصل التحويل" : "Mark not received"}</button> : null}
              </>
            ) : null}
          </>
        ) : <button
          type="button"
          className={`admin-product-status-pill admin-product-status-pill--${isPaid ? "published" : "draft"}`}
          aria-pressed={isPaid}
          disabled={isPaid && (order.status === "CANCELLED" || order.status === "DELIVERED")}
          aria-label={`${t.payment} ${order.orderNumber}: ${isPaid ? t.paid : t.notPaid}`}
          title={isPaid ? t.markNotPaid : t.markPaid}
          onClick={() => onPaymentChange(order.id, isPaid ? "PENDING" : "PAID")}
        >
          {isPaid ? t.paid : t.notPaid}
        </button>}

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
                  current.deliveryFeeConfirmedAt && !current.deliveryChargePending && current.status !== "CANCELLED" &&
                  current.status !== "DELIVERED" && !current.transactionReference) {
                const recipient = (await adminApi.storefrontSettings()).fawran;
                if (recipient) {
                  const link = invoiceUrl(current, window.location.origin);
                  message += isArabic
                    ? `\nتم تأكيد الإجمالي. يمكنك التحويل إلى ${recipient.name} (${recipient.identifier}) وإرسال المرجع عبر ${link}.`
                    : `\nThe final total is confirmed. You can transfer to ${recipient.name} (${recipient.identifier}) via Fawran and submit the reference at ${link}.`;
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
  const t = isArabic ? { pending: "معلق", accepted: "مقبول", declined: "مرفوض", completed: "مكتمل", status: "حالة الطلب", loading: "جارٍ تحميل الطلبات…", loadError: "تعذر تحميل الطلبات.", deleteOrder: (number: string) => `هل تريد حذف الطلب ${number}؟ لا يمكن التراجع.` } : { pending: "Pending", accepted: "Accepted", declined: "Declined", completed: "Completed", status: "Order status", loading: "Loading orders…", loadError: "Could not load orders.", deleteOrder: (number: string) => `Delete order ${number}? This cannot be undone.` };
  const listCopy = isArabic
    ? { search: "البحث", placeholder: "رقم الطلب أو الاسم أو الهاتف…", sort: "الترتيب", sorts: { newest: "الأحدث أولًا", oldest: "الأقدم أولًا", "total-desc": "الأعلى قيمة" }, empty: "لا توجد طلبات هنا." }
    : { search: "Search", placeholder: "Order number, name or phone…", sort: "Sort", sorts: { newest: "Newest first", oldest: "Oldest first", "total-desc": "Highest total" }, empty: "No orders here." };
  const tabLabels: Record<(typeof tabs)[number]["status"], string> = { PENDING: t.pending, CONFIRMED: t.accepted, CANCELLED: t.declined, DELIVERED: t.completed };
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<(typeof tabs)[number]["status"]>("PENDING");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(25);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<NonNullable<OrderPageParams["sort"]>>("newest");
  const q = useDebounced(search.trim());
  useEffect(() => { setPage(1); }, [activeTab, q, sort, pageSize]);
  // One page of one tab at a time from the server, with every tab's count; the old page stays while the next loads.
  const params: OrderPageParams = { page, pageSize, tab: activeTab, q: q || undefined, sort };
  const orders = useQuery({ queryKey: ["admin", "orders", "page", params], queryFn: () => adminApi.ordersPage(params), placeholderData: keepPreviousData });
  const products = useQuery({ queryKey: ["admin", "products"], queryFn: adminApi.products });

  function reconcileCommerceData() {
    queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
    queryClient.invalidateQueries({ queryKey: ["admin", "products"] });
    queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
    queryClient.invalidateQueries({ queryKey: ["admin", "sales"] });
    queryClient.invalidateQueries({ queryKey: ["products"] });
    queryClient.invalidateQueries({ queryKey: ["product"] });
    queryClient.invalidateQueries({ queryKey: ["catalog-filters"] });
  }

  const update = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      adminApi.updateOrderStatus(id, status),
    onMutate: async ({ id, status }) => {
      await queryClient.cancelQueries({ queryKey: ["admin", "orders"] });
      const previous = updateCachedLists<AdminOrder>(queryClient, ["admin", "orders"], (current) =>
        current.map((order) => order.id === id ? { ...order, status } : order),
      );
      return { previous };
    },
    onError: (_, __, context) => {
      restoreCachedLists(queryClient, context?.previous);
    },
    onSettled: reconcileCommerceData,
  });

  const acceptEdited = useMutation({
    mutationFn: ({ id, items }: { id: string; items: EditedOrderLine[] }) =>
      adminApi.acceptEditedOrder(id, items),
    onSuccess: (updated) => {
      updateCachedLists<AdminOrder>(queryClient, ["admin", "orders"], (current) =>
        current.map((order) => order.id === updated.id ? updated : order),
      );
    },
    onSettled: reconcileCommerceData,
  });

  const updatePayment = useMutation({
    mutationFn: ({ id, paymentStatus }: { id: string; paymentStatus: string }) =>
      adminApi.updatePaymentStatus(id, paymentStatus),
    onSuccess: (updated) => {
      updateCachedLists<AdminOrder>(queryClient, ["admin", "orders"], (current) =>
        current.map((order) => order.id === updated.id ? updated : order),
      );
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "sales"] });
    },
  });

  const deleteOrder = useMutation({
    mutationFn: adminApi.deleteOrder,
    onMutate: async (id: string) => {
      await queryClient.cancelQueries({ queryKey: ["admin", "orders"] });
      const previous = updateCachedLists<AdminOrder>(queryClient, ["admin", "orders"], (current) =>
        current.filter((order) => order.id !== id),
      );
      return { previous };
    },
    onError: (_, __, context) => {
      restoreCachedLists(queryClient, context?.previous);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "sales"] });
    },
  });

  // A status change can move an order to another tab after the server answers; until then it stays in place.
  const filteredOrders = useMemo(() => orders.data?.items ?? [], [orders.data]);

  const restoreOrder = useMutation({ mutationFn: adminApi.restoreOrder, onSettled: reconcileCommerceData });
  const deleteVisibleOrders = useMutation({
    mutationFn: async (tab: "CANCELLED" | "DELIVERED") => {
      const { count } = await adminApi.orderClearCount(tab);
      const accepted = window.confirm(isArabic
        ? `حذف ${count} طلبات مؤهلة نهائيًا؟ تُستثنى الطلبات ذات السجلات المالية أو الدفعات.`
        : `Permanently delete ${count} eligible orders? Orders with payments or accounting records are kept.`);
      return accepted && count ? adminApi.clearOrderTab(tab, count) : null;
    },
    onSettled: reconcileCommerceData,
  });

  function handleDelete(order: AdminOrder) {
    if (window.confirm(t.deleteOrder(order.orderNumber))) {
      deleteOrder.mutate(order.id);
    }
  }

  const canClearTab = activeTab === "CANCELLED" || activeTab === "DELIVERED";
  const activeLabel = tabLabels[activeTab];
  const mutationError =
    update.error
    ?? acceptEdited.error
    ?? updatePayment.error
    ?? deleteOrder.error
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
              updatePayment.reset();
              deleteOrder.reset();
              restoreOrder.reset();
              deleteVisibleOrders.reset();
            }}
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <div className="admin-order-toolbar">
        <OrderStatusTabs
          label={t.status}
          panelId="admin-order-panel"
          active={activeTab}
          onChange={setActiveTab}
          tabs={tabs.map((tab) => ({
            value: tab.status,
            label: tabLabels[tab.status],
            count: orders.data?.counts?.[tab.status] ?? 0,
            tone: TAB_TONES[tab.status],
          }))}
        />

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
      {products.isError ? (
        <p role="alert">Replacement plants could not be loaded. Full-order actions are still available.</p>
      ) : null}


      <div className="admin-order-list">
        {filteredOrders.map((order) => (
          <OrderCard
            key={order.id}
            order={order}
            products={products.data ?? []}
            onStatusChange={(id, status) => update.mutate({ id, status })}
            onPaymentChange={(id, paymentStatus) =>
              updatePayment.mutate({ id, paymentStatus })}
            onAcceptEdited={(id, items) => acceptEdited.mutate({ id, items })}
            onRestore={(id) => restoreOrder.mutate(id)}
            acceptingEdited={
              acceptEdited.isPending && acceptEdited.variables?.id === order.id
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
