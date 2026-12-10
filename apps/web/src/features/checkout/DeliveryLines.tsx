import { useSiteLanguage } from "../../app/providers";

// Availability is not a price quotation. Delivery charges remain an internal order workflow.
export function DeliveryLines({ subtotalQar }: { subtotalQar?: number }) {
  const { isArabic } = useSiteLanguage();
  return (
    <>
      <div className="checkout-summary__delivery" data-testid="delivery-line">
        <span>{isArabic ? "التوصيل متاح" : "Delivery available"}</span>
      </div>
      {subtotalQar !== undefined ? <div className="checkout-summary__total">
        <span>{isArabic ? "المجموع الفرعي للمنتجات" : "Product subtotal"}</span>
        <strong>{subtotalQar} QAR</strong>
      </div> : null}
    </>
  );
}
