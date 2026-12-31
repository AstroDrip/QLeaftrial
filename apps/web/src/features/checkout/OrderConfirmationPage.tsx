import { useLocation, useParams } from "react-router-dom";
import { StartingPriceNotice } from "../catalog/product-presentation";
import { LocalizedLink as Link } from "../../app/localized-links";
import { useSiteLanguage } from "../../app/providers";
import { Seo } from "../../components/Seo";
import { recallOrderSummary } from "./order-summary";
import { DeliveryLines } from "./DeliveryLines";

export function OrderConfirmationPage() {
  const { content, isArabic } = useSiteLanguage();
  const { orderNumber } = useParams();
  const location = useLocation();
  const summary = recallOrderSummary(orderNumber, location.state);

  if (!summary) {
    const title = isArabic ? "تأكيد الطلب غير متاح" : "Order confirmation unavailable";
    return (
      <section className="page-shell confirmation-page" data-testid="order-confirmation-page">
        <Seo title={title} description={title} path={`/order/${orderNumber ?? ""}`} noIndex />
        <div className="page-shell__header">
          <h1>{title}</h1>
        </div>
        <p className="page-shell__lead">{isArabic
          ? "إذا كنت قد أرسلت طلباً، تواصل مع المتجر للتحقق منه باستخدام رقم الطلب الظاهر أدناه."
          : "If you placed an order, contact the shop with the order number below to confirm it."}</p>
        {orderNumber && <p>{content.order.orderNumber}: <strong>{orderNumber}</strong></p>}
        <Link to="/shop" className="primary-button">{content.order.backToShop}</Link>
      </section>
    );
  }

  return (
    <section className="page-shell confirmation-page" data-testid="order-confirmation-page">
      <Seo title={isArabic ? "تم استلام الطلب" : "Order received"} description={isArabic ? "تأكيد طلبك من QLeaves." : "Your QLeaves order confirmation."} path={`/order/${orderNumber ?? ""}`} noIndex />
      <div className="page-shell__header">
        <p className="eyebrow">{content.order.confirmation}</p>
        <h1>{content.order.confirmation}</h1>
      </div>

      <div className="confirmation-card">
        <p>
          {content.order.orderNumber}: <strong>{orderNumber}</strong>
        </p>
        <ul>
          <li>{content.order.statusPending}</li>
          <li>{content.order.paymentPending}</li>
        </ul>
      </div>

      <div className="confirmation-summary">
        <h2>{content.order.summary}</h2>
        {summary.priceConfirmationPending ? <StartingPriceNotice isArabic={isArabic} /> : null}
        {summary.paymentMethod === "FAWRAN" ? <p>{summary.deliveryChargePending !== false || summary.priceConfirmationPending
          ? (isArabic ? "انتظر تأكيد إجمالي الطلب قبل التحويل." : "Wait until your final order amount is confirmed before transferring.")
          : (isArabic ? "سيتحقق المتجر من استلام التحويل البنكي." : "The shop will verify receipt of your account transfer.")}</p> : null}
        <ul>
          {summary.items.map((item, index) => (
            <li key={`${item.name}-${index}`}>
              <span>{(isArabic ? item.nameAr || item.name : item.name)}{item.quantity > 1 ? ` × ${item.quantity}` : ""}</span>
              <strong>{item.unitPriceQar * item.quantity} QAR</strong>
            </li>
          ))}
          <li>
            <span>{isArabic ? "المجموع الفرعي للمنتجات" : "Product subtotal"}</span>
            <strong>{summary.subtotalQar} QAR</strong>
          </li>
        </ul>
        <DeliveryLines subtotalQar={summary.subtotalQar} showSubtotal={false} />
      </div>

      <Link to="/shop" className="primary-button">
        {content.order.backToShop}
      </Link>
    </section>
  );
}
