import { useSiteLanguage } from "../../app/providers";

export function DeliveryLines({ subtotalQar, showSubtotal = true }: { subtotalQar?: number; showSubtotal?: boolean }) {
  const { isArabic } = useSiteLanguage();
  return (
    <>
      <div className="checkout-summary__delivery" data-testid="delivery-line">
        <span>{isArabic ? "التوصيل متاح، وسيتم تأكيد الرسوم" : "Delivery available; final fee to be confirmed"}</span>
      </div>
      {subtotalQar !== undefined && showSubtotal ? <div className="checkout-summary__total">
        <span>{isArabic ? "المجموع الفرعي للمنتجات" : "Product subtotal"}</span>
        <strong>{subtotalQar} QAR</strong>
      </div> : null}
    </>
  );
}
