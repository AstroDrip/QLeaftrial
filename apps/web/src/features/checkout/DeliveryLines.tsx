import { useSiteLanguage } from "../../app/providers";
import { deliveryChargeToConfirm } from "../cart/delivery-rules";

export function DeliveryLines({ subtotalQar, showSubtotal = true }: { subtotalQar?: number; showSubtotal?: boolean }) {
  const { isArabic } = useSiteLanguage();
  const free = subtotalQar !== undefined && !deliveryChargeToConfirm(subtotalQar);
  return (
    <>
      <div className="checkout-summary__delivery" data-testid="delivery-line">
        <span>{free ? (isArabic ? "توصيل مجاني" : "Free delivery") : (isArabic ? "التوصيل متاح، وسيتم تأكيد الرسوم" : "Delivery available; final fee to be confirmed")}</span>
      </div>
      {subtotalQar !== undefined && showSubtotal ? <div className="checkout-summary__total">
        <span>{isArabic ? "المجموع الفرعي للمنتجات" : "Product subtotal"}</span>
        <strong>{subtotalQar} QAR</strong>
      </div> : null}
    </>
  );
}
