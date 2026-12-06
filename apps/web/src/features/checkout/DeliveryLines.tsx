import { useSiteLanguage } from "../../app/providers";

// Delivery charges are confirmed by the owner, independently of order value.
export function DeliveryLines({ subtotalQar, pending, placed = false }: { subtotalQar: number; pending: boolean; placed?: boolean }) {
  const { content, isArabic } = useSiteLanguage();
  const t = isArabic
    ? {
        delivery: "التوصيل",
        toConfirm: "سيتم تأكيدها",
        free: "تم التأكيد",
        totalBefore: "الإجمالي قبل التوصيل",
        notice: "نوصل إلى جميع أنحاء قطر. سيتواصل معك فريقنا لتأكيد رسوم التوصيل.",
        noticePlaced: "سيتواصل معك فريقنا لتأكيد رسوم التوصيل قبل التوصيل.",
      }
    : {
        delivery: "Delivery",
        toConfirm: "To be confirmed",
        free: "Confirmed",
        totalBefore: "Total before delivery",
        notice: "Delivery is available across Qatar. Our team will contact you to confirm the delivery charge.",
        noticePlaced: "Our team will contact you to confirm the delivery charge before delivery.",
      };
  return (
    <>
      <div className="checkout-summary__delivery" data-testid="delivery-line">
        <span>{t.delivery}</span>
        <strong>{pending ? t.toConfirm : t.free}</strong>
      </div>
      <div className="checkout-summary__total">
        <span>{pending ? t.totalBefore : content.checkout.total}</span>
        <strong>{subtotalQar} QAR</strong>
      </div>
      {pending ? <p className="delivery-charge-notice" role="note" data-testid="delivery-charge-notice">{placed ? t.noticePlaced : t.notice}</p> : null}
    </>
  );
}
