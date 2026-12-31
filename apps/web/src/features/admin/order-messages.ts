import type { AdminOrder, AdminOrderItem, EditedOrderLine, OrderChange } from "./admin-api";

type Language = "en" | "ar";

// What an unsaved edit of a pending order would change, worked out the same way the server records
// it when the edited order is accepted.
export function describeDraftChanges(
  items: AdminOrderItem[],
  draft: EditedOrderLine[],
  products: Array<{ id: string; name: string }>,
): OrderChange[] {
  const changes: OrderChange[] = [];
  for (const item of items) {
    const edit = draft.find((line) => line.orderItemId === item.id);
    if (!edit) continue;
    if (!edit.included) {
      changes.push({ type: "removed", name: item.productName, quantity: item.quantity });
    } else if (edit.productId !== item.productId) {
      const replacement = products.find((product) => product.id === edit.productId);
      changes.push({ type: "replaced", from: item.productName, to: replacement?.name ?? item.productName, quantity: edit.quantity });
    } else if (edit.quantity !== item.quantity) {
      changes.push({ type: "quantity", name: item.productName, from: item.quantity, to: edit.quantity });
    }
  }
  return changes;
}

export function changeLine(change: OrderChange, language: Language): string {
  if (language === "ar") {
    if (change.type === "removed") return `تمت إزالة: ${change.name} × ${change.quantity}`;
    if (change.type === "quantity") return `${change.name}: تغيّرت الكمية من ${change.from} إلى ${change.to}`;
    return `تم استبدال ${change.from} بـ ${change.to} × ${change.quantity}`;
  }
  if (change.type === "removed") return `Removed: ${change.name} × ${change.quantity}`;
  if (change.type === "quantity") return `${change.name}: quantity changed from ${change.from} to ${change.to}`;
  return `Replaced ${change.from} with ${change.to} × ${change.quantity}`;
}

// The customer opens this with the token the server signed for their order.
export function invoiceUrl(order: Pick<AdminOrder, "orderNumber" | "invoiceToken">, origin: string): string {
  return `${origin}/invoice/${encodeURIComponent(order.orderNumber)}?token=${encodeURIComponent(order.invoiceToken)}`;
}

export function whatsappPhone(phone: string): string {
  const digits = phone.replace(/[٠-٩۰-۹]/g, (digit) =>
    String(digit.charCodeAt(0) - (digit.charCodeAt(0) >= 0x6f0 ? 0x6f0 : 0x660))
  ).replace(/[^\d]/g, "").replace(/^00/, "");
  return digits.length === 8 ? `974${digits}` : digits;
}

type MessageInput = {
  order: AdminOrder;
  language: Language;
  origin: string;
  // For a pending order: the edits in the order editor that have not been accepted yet, and the total they give.
  pending?: { changes: OrderChange[]; total: number };
};

const copy = {
  en: {
    declined: (name: string, number: string) => `Hello ${name}, we're sorry, but order ${number} could not be fulfilled.`,
    received: (name: string, number: string, total: number) => `Hello ${name}, we have received your order ${number} (total ${total} QAR) and will confirm it shortly.`,
    updating: (name: string, number: string) => `Hello ${name}, regarding your order ${number}, we need to update it:`,
    newTotal: (total: number) => `New total: ${total} QAR`,
    confirmReply: "Please reply to let us know if this works for you.",
    changed: (number: string) => `Here is what changed in your order ${number}:`,
    thanks: [
      "Thank you for choosing us 🌿",
      "We truly appreciate your order and the trust you’ve placed in us. Every pot is prepared with care, love, and attention to detail.",
      "We hope you enjoy every breath! 🪴",
    ],
    support: "Thank you for supporting QLeaves 💚",
    invoice: "Your invoice:",
  },
  ar: {
    declined: (name: string, number: string) => `مرحبًا ${name}، نأسف لعدم تمكننا من تنفيذ الطلب ${number}.`,
    received: (name: string, number: string, total: number) => `مرحبًا ${name}، استلمنا طلبك ${number} (الإجمالي ${total} ر.ق) وسنؤكده قريبًا.`,
    updating: (name: string, number: string) => `مرحبًا ${name}، بخصوص طلبك ${number}، نحتاج إلى تعديله:`,
    newTotal: (total: number) => `الإجمالي الجديد: ${total} ر.ق`,
    confirmReply: "يرجى الرد لإعلامنا إن كان هذا مناسبًا لك.",
    changed: (number: string) => `هذه هي التغييرات التي أُجريت على طلبك ${number}:`,
    thanks: [
      "شكرًا لاختياركم لنا 🌿",
      "نقدّر طلبكم وثقتكم بنا من القلب. نُجهّز كل أصيص بعناية ومحبة واهتمام بالتفاصيل.",
      "نتمنى أن تستمتعوا بكل نَفَس! 🪴",
    ],
    support: "شكرًا لدعمكم QLeaves 💚",
    invoice: "فاتورتكم:",
  },
} as const;

export function whatsappText({ order, language, origin, pending }: MessageInput): string {
  const t = copy[language];
  const bullets = (changes: OrderChange[]) => changes.map((change) => `• ${changeLine(change, language)}`);
  const ar = language === "ar";
  const paid = order.paymentStatus === "PAID";
  const method = order.paymentMethod === "FAWRAN" ? (ar ? "تحويل بنكي" : "Account Transfer") :
    order.paymentMethod === "COD" ? (ar ? "الدفع عند الاستلام" : "Cash on delivery") : (ar ? "رابط دفع" : "Payment link");
  const payment = paid ? (ar ? "تم تأكيد الدفع." : "Payment confirmed.") : order.paymentStatus === "FAILED"
    ? (ar ? "تعذر تأكيد الدفع. يرجى التواصل معنا." : "Payment was not received. Please contact us for the next step.")
    : order.status === "DELIVERED"
      ? (ar ? "الطلب مكتمل والدفع غير مؤكد. يرجى التواصل معنا." : "The order is complete and payment is unconfirmed. Please contact us to reconcile it.")
      : order.paymentMethod === "COD"
        ? (ar ? "الدفع مستحق عند الاستلام." : "Payment is due on delivery.")
        : order.paymentMethod === "FAWRAN" && !order.transactionReference
          ? (ar ? "لم يتم تأكيد استلام أي دفعة." : "No payment has been confirmed.")
          : (ar ? "الدفع بانتظار التأكيد." : "Payment is awaiting confirmation.");
  const paymentLine = `${method} · ${payment}`;
  const total = order.subtotalQar + order.deliveryFeeQar;
  // Sent while a starting price is still open: ask the customer to agree the height and price.
  const priceNote = order.priceConfirmationPending
    ? (ar ? "أسعار النباتات الخارجية أعلاه هي أسعار البداية. سنؤكد معك الطول المتوفر والسعر النهائي." : "Outdoor plant prices above are starting prices. We will confirm the available height and final price with you.")
    : null;
  // While an outdoor price is open, no figure may read as the final total.
  const amount = order.deliveryChargePending
    ? (ar ? `قيمة المنتجات ${order.subtotalQar} ر.ق. والتوصيل متاح؛ سيتم تأكيد الرسوم.` : `Product subtotal: ${order.subtotalQar} QAR. Delivery is available; the final fee will be confirmed.`)
    : order.priceConfirmationPending
      ? (ar ? `الإجمالي المبدئي: ${total} ر.ق (ليس نهائيًا)` : `Starting total: ${total} QAR (not final)`)
      : order.subtotalQar >= FREE_DELIVERY_THRESHOLD_QAR && order.deliveryFeeQar === 0
        ? (ar ? `إجمالي الطلب: ${total} ر.ق. التوصيل مجاني.` : `Order total: ${total} QAR. Delivery is free.`)
        : (ar ? `إجمالي الطلب: ${total} ر.ق` : `Order total: ${total} QAR`);

  if (order.status === "CANCELLED") {
    const outcome = paid
      ? (ar ? "تم استلام الدفع. يرجى التواصل معنا لمتابعة رد المبلغ." : "Payment was received. Please contact us about the refund follow-up.")
      : (ar ? "لم يتم تأكيد استلام أي دفعة." : "No payment was confirmed.");
    return [t.declined(order.customerName, order.orderNumber), amount, `${method} · ${outcome}`].join("\n");
  }

  if (order.status === "PENDING") {
    if (!pending?.changes.length) {
      const open = order.deliveryChargePending || order.priceConfirmationPending;
      const received = open
        ? (ar ? `مرحبًا ${order.customerName}، استلمنا طلبك ${order.orderNumber} وسنؤكده قريبًا.` : `Hello ${order.customerName}, we have received your order ${order.orderNumber} and will confirm it shortly.`)
        : t.received(order.customerName, order.orderNumber, total);
      return [received, ...(open ? [amount] : []), ...(priceNote ? [priceNote] : []), paymentLine].join("\n");
    }
    return [t.updating(order.customerName, order.orderNumber), ...bullets(pending.changes), ...(order.priceConfirmationPending ? [] : [t.newTotal(pending.total + order.deliveryFeeQar)]), ...(priceNote ? [priceNote] : []), "", t.confirmReply].join("\n");
  }

  const status = order.status === "DELIVERED"
    ? (ar ? `تم إكمال طلبك ${order.orderNumber}.` : `Your order ${order.orderNumber} is complete.`)
    : (ar ? `تم قبول طلبك ${order.orderNumber}.` : `Your order ${order.orderNumber} was accepted.`);
  const lines: string[] = [status, amount, ...(priceNote ? [priceNote] : []), paymentLine, "", t.thanks[0], "", t.thanks[1], "", t.thanks[2], ""];
  if (order.editChanges.length) lines.push(t.changed(order.orderNumber), ...bullets(order.editChanges), t.newTotal(order.subtotalQar + order.deliveryFeeQar), "");
  lines.push(t.support, "", `${t.invoice} ${invoiceUrl(order, origin)}`);
  return lines.join("\n");
}
import { FREE_DELIVERY_THRESHOLD_QAR } from "../cart/delivery-rules";
