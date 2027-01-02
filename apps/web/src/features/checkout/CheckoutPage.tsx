import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { isStartingPrice, StartingPriceNotice } from "../catalog/product-presentation";
import { useNavigate } from "react-router-dom";
import { LocalizedLink as Link } from "../../app/localized-links";
import { useSiteLanguage, useStoreSettings } from "../../app/providers";
import { Seo } from "../../components/Seo";
import { useCartStore, cartSubtotal } from "../cart/cart-store";
import { ApiClientError } from "../../lib/api-error";
import { acknowledgeSubmission, resumePendingOrder, submitOrder, useOrderSubmission } from "./order-submission";
import { OrderSubmissionPanel } from "./OrderSubmissionPanel";
import { submissionCopy } from "./submission-copy";
import { DeliveryLines } from "./DeliveryLines";
import { LocationPicker, type ResolvedPlace } from "./LocationPicker";
import { emptyLocation, isConfirmed, locationPayload, unconfirm, type DeliveryLocationState, type LocationDetails } from "./delivery-location";
import { newOrderRequiresDeliveryFeeConfirmation } from "../cart/delivery-rules";
import { qatarPhoneInput } from "./qatar-phone";
import { friendlyError } from "../../lib/friendly-error";

const initialForm = {
  name: "",
  phone: "",
  email: "",
  address: "",
  area: "",
  notes: "",
  payment: "cod" as "cod" | "fawran",
  transactionReference: "",
};

/** The address line written from the pin and the details the customer gave: flat, building, street, zone, area. */
export function composeAddressLine(details: LocationDetails, place: ResolvedPlace | null, isArabic: boolean): string {
  const parts = [
    details.unit.trim(),
    details.building.trim() && (isArabic ? `مبنى ${details.building.trim()}` : `Building ${details.building.trim()}`),
    details.street.trim() || place?.street || "",
    details.zone.trim() && (isArabic ? `منطقة ${details.zone.trim()}` : `Zone ${details.zone.trim()}`),
    details.area.trim() || place?.area || "",
  ].filter(Boolean);
  return [...new Set(parts)].join(isArabic ? "، " : ", ").slice(0, 240);
}

export function CheckoutPage() {
  const { content, isArabic } = useSiteLanguage();
  const recipient = useStoreSettings().data?.fawran;
  const navigate = useNavigate();
  const [form, setForm] = useState(initialForm);
  const items = useCartStore((state) => state.items);
  const fawran = form.payment === "fawran";
  const feePending = newOrderRequiresDeliveryFeeConfirmation(cartSubtotal(items));
  const startingPrices = items.some(isStartingPrice);
  // Either unknown means the customer must not be asked to transfer money yet.
  const amountPending = feePending || startingPrices;
  const [error, setError] = useState("");
  // The order is sent, retried and recovered by the submission runner (order-submission.ts), which keeps it on this
  // device until QLeaves confirms it. This page only starts it and shows where it stands.
  const submission = useOrderSubmission();
  const submitting = submission.phase === "sending" || submission.phase === "confirming" || submission.phase === "waiting";
  // Delivery location: a confirmed map pin is required, unless the map or address search is not working, in which
  // case the customer may continue with their written address (the order is marked for the team to check).
  const [location, setLocation] = useState<DeliveryLocationState>(emptyLocation);
  const [mapAvailable, setMapAvailable] = useState(true);
  const [writtenOnly, setWrittenOnly] = useState(false);
  const [locationError, setLocationError] = useState("");
  const addressDetails = useRef<HTMLDetailsElement>(null);
  const locationSection = useRef<HTMLDivElement>(null);
  const locationConfirmed = isConfirmed(location);
  const useWrittenAddress = !locationConfirmed && !mapAvailable && writtenOnly;

  // The pin fills the address line and the delivery area. A field is only filled while it is empty or still holds
  // what we filled before; once the customer types in it, it is theirs.
  const [place, setPlace] = useState<ResolvedPlace | null>(null);
  const formNow = useRef(form);
  formNow.current = form;
  const autoAddress = useRef("");
  const autoArea = useRef("");
  const movedHandled = useRef<ResolvedPlace | null>(null);
  useEffect(() => {
    if (!location.selection) return;
    const line = composeAddressLine(location.details, place, isArabic) || location.selection.formattedAddress.slice(0, 240);
    const areaKey = place?.municipality?.key;
    const areaLabel = areaKey ? content.checkout.deliveryAreas[areaKey] : "";
    // A pin in a different neighbourhood makes a hand-edited address line stale too: it is written afresh.
    if (place?.movedArea && movedHandled.current !== place) {
      movedHandled.current = place;
      autoAddress.current = formNow.current.address;
      autoArea.current = formNow.current.area;
    }
    // Decided here, outside the state updater (updaters must stay free of side effects: React may run them twice).
    const current = formNow.current;
    const patch: Partial<typeof initialForm> = {};
    if (line && (!current.address || current.address === autoAddress.current) && current.address !== line) {
      autoAddress.current = line;
      patch.address = line;
    }
    if (areaLabel && (!current.area || current.area === autoArea.current) && current.area !== areaLabel) {
      autoArea.current = areaLabel;
      patch.area = areaLabel;
    }
    if (Object.keys(patch).length) setForm((previous) => ({ ...previous, ...patch }));
  }, [location.selection, location.details, place, isArabic, content.checkout.deliveryAreas]);

  function handleChange(
    event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>,
  ) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: name === "phone" ? qatarPhoneInput(value, current.phone) : value }));
    // The written address is supplemental; changing it does not move the confirmed map pin.
  }

  function handlePaymentChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.value as "cod" | "fawran";
    setForm((current) => {
      const next = { ...current, payment: value };
      // Switching away from Fawran must never attach an unsent Fawran reference to a COD order.
      if (value === "cod" && current.payment === "fawran") {
        next.transactionReference = "";
      }
      return next;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (items.length === 0) {
      setError(isArabic ? "سلة المشتريات فارغة." : "Your cart is empty.");
      return;
    }
    if (submitting) return;
    if (fawran && !recipient) {
      setError(isArabic ? "التحويل البنكي غير متاح حالياً." : "Account Transfer is currently unavailable.");
      return;
    }
    if (!locationConfirmed && !useWrittenAddress) {
      setLocationError(isArabic ? "يرجى تحديد موقع التوصيل على الخريطة وتأكيده." : "Please find your delivery location on the map and confirm it.");
      locationSection.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
      // The map is equally valid; do not redirect the customer into the optional search.
      return;
    }
    if (!/^[0-9]{8}$/.test(form.phone)) {
      setError(isArabic ? "أدخل رقم هاتف قطريًا من ثمانية أرقام." : "Enter an eight-digit Qatar phone number.");
      return;
    }
    if (!form.area || form.address.trim().length < 3) {
      if (addressDetails.current) addressDetails.current.open = true;
      setLocationError(isArabic ? "أكمل البلدية والعنوان أدناه." : "Complete the municipality and address below.");
      locationSection.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
      return;
    }
    setLocationError("");
    const payload = {
      customerName: form.name,
      phone: `+974${form.phone}`,
      email: form.email,
      addressLine1: form.address,
      area: form.area,
      deliveryNotes: form.notes,
      paymentMethod: fawran ? "FAWRAN" : "COD",
      ...(fawran && !amountPending && form.transactionReference.trim() ? { transactionReference: form.transactionReference.trim() } : {}),
      items: items.map(({ id, quantity }) => ({ productId: id, quantity })),
      ...(locationConfirmed ? { deliveryLocation: locationPayload(location) } : {}),
      ...(useWrittenAddress ? { deliveryLocationManual: true } : {}),
      // The total the customer is looking at: if today's prices differ, the order is not placed and they are told.
      expectedSubtotalQar: cartSubtotal(items),
    };
    await submitOrder(payload, Object.fromEntries(items.map((item) => [item.id, item.nameAr?.trim() || null])));
  }

  // An unfinished order saved on this device (a refresh, a reopened tab) is picked up and sent again.
  useEffect(() => { void resumePendingOrder(); }, []);

  // Confirmed by QLeaves: only now the confirmation page. (The runner has already emptied the cart.)
  useEffect(() => {
    if (submission.phase !== "accepted" || !submission.accepted) return;
    const order = submission.accepted;
    acknowledgeSubmission();
    navigate(`/order/${order.orderNumber}`, { state: { order } });
  }, [submission.phase, submission.accepted, navigate]);

  // A definite answer that needs the customer: the details are still on the form and the cart is untouched.
  useEffect(() => {
    if (submission.phase !== "rejected" || !submission.rejection) return;
    const rejection = submission.rejection;
    acknowledgeSubmission();
    // The server re-checks the pin: outside Qatar or confirmed too long ago means confirming it again.
    if (rejection instanceof ApiClientError && (rejection.code === "LOCATION_OUTSIDE_QATAR" || rejection.code === "LOCATION_CONFIRMATION_STALE")) {
      setLocation((current) => unconfirm(current));
      setLocationError(rejection.code === "LOCATION_OUTSIDE_QATAR"
        ? (isArabic ? "يجب أن يكون موقع التوصيل داخل قطر." : "The delivery location must be in Qatar.")
        : (isArabic ? "يرجى تأكيد موقع التوصيل مرة أخرى." : "Please confirm your delivery location again."));
      // Scrolling is a nicety: where it is not supported it must never break the page.
      locationSection.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
      return;
    }
    const copy = submissionCopy[isArabic ? "ar" : "en"];
    if (rejection instanceof ApiClientError && rejection.code === "PRICE_CHANGED") {
      // Today's prices go into the cart, and the customer sees exactly what changed before ordering again.
      const current = Array.isArray(rejection.details?.items) ? rejection.details!.items as Array<{ productId?: unknown; priceQar?: unknown }> : [];
      const prices = new Map(current.filter((item) => typeof item.productId === "string" && typeof item.priceQar === "number").map((item) => [item.productId as string, item.priceQar as number]));
      const cart = useCartStore.getState().items;
      const changes = cart.filter((item) => prices.has(item.id) && prices.get(item.id) !== item.priceQar)
        .map((item) => copy.priceChange(isArabic ? item.nameAr?.trim() || item.name : item.name, item.priceQar, prices.get(item.id)!));
      useCartStore.setState({ items: cart.map((item) => (prices.has(item.id) ? { ...item, priceQar: prices.get(item.id)! } : item)) });
      setError(changes.length ? copy.pricesChanged(changes) : copy.pricesChangedGeneral);
      return;
    }
    if (rejection instanceof ApiClientError && rejection.code === "IDEMPOTENCY_KEY_REUSED") {
      setError(copy.keyReused);
      return;
    }
    setError(friendlyError(rejection, isArabic ? "ar" : "en"));
  }, [submission.phase, submission.rejection, isArabic]);

  return (
    <section className="page-shell checkout-page" data-testid="checkout-page">
      <Seo title={content.checkout.title} description={isArabic ? "أرسل تفاصيل طلب نباتات QLeaves." : "Submit your QLeaves plant order details."} path="/checkout" noIndex />
      <div className="page-shell__header">
        <p className="eyebrow">{content.checkout.title}</p>
        <h1>{content.checkout.guestHeading}</h1>
      </div>

      <p className="page-shell__lead">{content.checkout.guestNotice}</p>


      {error ? <p role="alert">{error}</p> : null}
      <form className="checkout-form" onSubmit={handleSubmit}>
        <div className="checkout-form__grid">
          <label>
            <span>{content.checkout.customerName}</span>
            <input
              name="name"
              required
              minLength={2}
              maxLength={120}
              value={form.name}
              onChange={handleChange}
              placeholder={isArabic ? "عائشة رحمن" : "Aisha Rahman"}
            />
          </label>

          <label>
            <span>{content.checkout.phone}</span>
            <div className="checkout-phone" dir="ltr">
              <span aria-hidden="true">+974</span>
              <input name="phone" type="tel" inputMode="numeric" autoComplete="tel-national" required
                pattern="[0-9]{8}" minLength={8} maxLength={8} value={form.phone} onChange={handleChange}
                onPaste={(event) => { event.preventDefault(); const raw = event.clipboardData.getData("text"); setForm(current => ({ ...current, phone: qatarPhoneInput(raw, current.phone) })); }}
                placeholder="55551234" aria-label={isArabic ? "رقم هاتف قطر (ثمانية أرقام)" : "Qatar phone (eight digits)"} />
            </div>
          </label>

          <label>
            <span>{content.checkout.email}</span>
            <input
              name="email"
              type="email"
              maxLength={200}
              value={form.email}
              onChange={handleChange}
              placeholder="hello@example.com"
            />
          </label>

          <div className="checkout-form__full" ref={locationSection}>
            <LocationPicker
              language={isArabic ? "ar" : "en"}
              value={location}
              onChange={(next) => { setLocation(next); if (isConfirmed(next)) setLocationError(""); }}
              onAvailabilityChange={setMapAvailable}
              onResolved={(resolved) => {
                setPlace(resolved);
                if (!resolved?.municipality && autoArea.current && formNow.current.area === autoArea.current) {
                  autoArea.current = "";
                  setForm(current => ({ ...current, area: "" }));
                }
              }}
              error={locationError}
            />
            {!mapAvailable && !locationConfirmed ? (
              <label className="checkout-form__fallback">
                <input type="checkbox" checked={writtenOnly} onChange={(event) => setWrittenOnly(event.target.checked)} />
                <span>{isArabic ? "الخريطة لا تعمل الآن. أكمل الطلب بعنواني المكتوب، وسيتواصل الفريق للتأكد من الموقع." : "The map is not working right now. Continue with my written address; the team will contact me to confirm the location."}</span>
              </label>
            ) : null}
            <details ref={addressDetails} className="checkout-address-details" open={useWrittenAddress || (locationConfirmed && (!form.area || form.address.trim().length < 3)) ? true : undefined}>
              <summary>{isArabic ? "تفاصيل العنوان والبلدية" : "Address and municipality details"}</summary>
              <p>{isArabic ? "يتم تعبئة هذه الحقول من الخريطة عند توفرها." : "These fields are filled from the map when available."}</p>
              <label>
                <span>{isArabic ? "عنوان التوصيل الكامل" : "Full delivery address"}</span>
                <input
                  name="address"
                  maxLength={240}
                  value={form.address}
                  onChange={handleChange}
                  placeholder={isArabic ? "فيلا 12، شارع 30" : "Villa 12, Street 30"}
                />
              </label>

              <label>
                <span>{content.checkout.area}</span>
                <select
                  name="area"
                  value={form.area}
                  onChange={handleChange}
                >
                  <option value="">{content.checkout.selectDeliveryArea}</option>
                  {Object.entries(content.checkout.deliveryAreas).map(([key, label]) => (
                    <option key={key} value={label}>{label}</option>
                  ))}
                </select>
              </label>
            </details>
          </div>

          <div className="checkout-form__full">
            <span className="checkout-form__label-text">{content.checkout.paymentMethod}</span>
            <div
              role="radiogroup"
              aria-label={content.checkout.paymentMethod}
              className="checkout-payment-segment"
            >
              <label className="checkout-payment-option" data-selected={form.payment === "cod"}>
                <input
                  type="radio"
                  name="payment"
                  value="cod"
                  checked={form.payment === "cod"}
                  onChange={handlePaymentChange}
                />
                <span>{content.checkout.paymentCod}</span>
              </label>
              <label className="checkout-payment-option" data-selected={form.payment === "fawran"}>
                <input
                  type="radio"
                  name="payment"
                  value="fawran"
                  checked={form.payment === "fawran"}
                  onChange={handlePaymentChange}
                />
                <span>{content.checkout.paymentFawran}</span>
              </label>
            </div>
          </div>
          {fawran && !recipient ? (
            <p className="checkout-form__full" role="alert">
              {isArabic ? "التحويل البنكي غير متاح حالياً." : "Account Transfer is currently unavailable."}
            </p>
          ) : null}
          {fawran && recipient ? (
            <div className="checkout-form__full">
              {amountPending ? (
                <p>{isArabic ? "أرسل الطلب أولاً وانتظر تأكيد الإجمالي قبل التحويل." : "Submit your order first. Wait for the shop to confirm the final amount before transferring."}</p>
              ) : (
                <>
                  <p>{isArabic ? "حوّل عبر تطبيق مصرفك إلى المستلم الموضح أدناه. يتحقق المتجر من استلام المبلغ." : "Transfer using your banking app. The shop will verify that the funds arrived."}</p>
                  <p><strong>{cartSubtotal(items)} QAR</strong> · {recipient.name} · <bdi>{recipient.identifier}</bdi></p>
                </>
              )}
              <label>
                <span>{isArabic ? "مرجع التحويل (اختياري)" : "Transfer reference (optional)"}</span>
                <input name="transactionReference" value={form.transactionReference} onChange={handleChange} maxLength={120} />
              </label>
              <p className="checkout-payment-reference-note">{isArabic ? "المرجع للمعلومات فقط. يؤكد المتجر استلام المبلغ." : "A reference is information only. The shop must confirm receipt."}</p>
            </div>
          ) : null}

          <label className="checkout-form__full">
            <span>{content.checkout.deliveryNotes}</span>
            <textarea
              name="notes"
              value={form.notes}
              onChange={handleChange}
              maxLength={500}
              placeholder={isArabic ? "يرجى قرع الجرس أو ترك الطلب عند الاستقبال." : "Ring the bell or leave at reception."}
            />
          </label>
        </div>

        <div className="checkout-summary">
          <h2>{content.order.summary}</h2>
          <ul>
            <li>
              <span>{items.map((item) => `${isArabic ? item.nameAr?.trim() || item.name : item.name} × ${item.quantity}`).join(isArabic ? "، " : ", ")}</span>
              <strong>{startingPrices ? (isArabic ? `يبدأ من ${cartSubtotal(items)} QAR` : `From QAR ${cartSubtotal(items)}`) : `${cartSubtotal(items)} QAR`}</strong>
            </li>
          </ul>
          <DeliveryLines subtotalQar={cartSubtotal(items)} />
          {startingPrices ? <StartingPriceNotice isArabic={isArabic} /> : null}
        </div>

        {submission.phase === "confirming" || submission.phase === "waiting" ? (
          <OrderSubmissionPanel isArabic={isArabic} />
        ) : (
          <button type="submit" className="primary-button" disabled={items.length === 0 || submitting} aria-busy={submitting || undefined}>
            {submitting ? submissionCopy[isArabic ? "ar" : "en"].sending : content.checkout.placeOrder}
          </button>
        )}
        <p className="checkout-form__legal">
          {isArabic ? <>بإرسال الطلب، فإنك توافق على <Link to="/terms">الشروط والأحكام</Link> وتقر بالاطلاع على <Link to="/privacy">سياسة الخصوصية</Link> ومعلومات <Link to="/shipping-returns">الشحن والإرجاع</Link>.</> : <>By placing an order, you agree to the <Link to="/terms">Terms &amp; Conditions</Link> and acknowledge the <Link to="/privacy">Privacy Policy</Link> and <Link to="/shipping-returns">Shipping &amp; Returns</Link> information.</>}
        </p>
      </form>
    </section>
  );
}
