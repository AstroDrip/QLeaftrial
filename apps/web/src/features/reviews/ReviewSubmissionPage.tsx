import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Seo } from "../../components/Seo";
import { useSiteLanguage } from "../../app/providers";
import { friendlyError } from "../../lib/friendly-error";
import { ApiClientError } from "../../lib/api-error";
import { reviewApi } from "./review-api";
import { REVIEW_PHOTO_MAX_BYTES, REVIEW_PHOTO_TYPES, reviewPhotoDataUrl } from "../admin/review-photo";
import "./review-submission.css";

const STARS = [1, 2, 3, 4, 5] as const;

function readInvitationToken(): string | null {
  const fragment = window.location.hash.startsWith("#") ? window.location.hash.slice(1) : window.location.hash;
  const token = new URLSearchParams(fragment).get("token");
  // The token is a bearer credential. Remove it from the address bar and browser history immediately after reading.
  if (token) window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
  return token && /^[A-Za-z0-9_-]{40,80}$/.test(token) ? token : null;
}

export function ReviewSubmissionPage() {
  const { isArabic } = useSiteLanguage();
  const invitationToken = useRef<string | null | undefined>(undefined);
  const [token, setToken] = useState<string | null>(null);
  const [tokenRead, setTokenRead] = useState(false);
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const [imageDataUrl, setImageDataUrl] = useState<string | undefined>();
  const [photoName, setPhotoName] = useState("");
  const [photoError, setPhotoError] = useState("");
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    // Strict Mode replays effects in development. Cache the one-time fragment
    // read so the second setup cannot lose the token after the URL is cleaned.
    if (invitationToken.current === undefined) invitationToken.current = readInvitationToken();
    setToken(invitationToken.current);
    setTokenRead(true);
  }, []);

  const invitation = useQuery({
    queryKey: ["review-invitation", token],
    queryFn: () => reviewApi.inspectInvitation(token!),
    enabled: Boolean(token),
    retry: false,
    staleTime: 0,
  });
  const submit = useMutation({
    mutationFn: () => reviewApi.submitInvitation({ token: token!, rating, body, ...(imageDataUrl ? { imageDataUrl } : {}) }),
    onSuccess: () => setSuccess(true),
  });

  const choosePhoto = async (file?: File) => {
    setPhotoError("");
    if (!file) return;
    if (!REVIEW_PHOTO_TYPES.includes(file.type)) {
      setPhotoError(isArabic ? "اختر صورة بصيغة PNG أو JPG أو WebP." : "Choose a PNG, JPG or WebP image.");
      return;
    }
    if (file.size > REVIEW_PHOTO_MAX_BYTES) {
      setPhotoError(isArabic ? "يجب أن يكون حجم الصورة أقل من 20 ميغابايت." : "The photo must be smaller than 20 MB.");
      return;
    }
    try {
      const encoded = await reviewPhotoDataUrl(file);
      if (encoded.length > 3_000_000) throw new Error("The compressed image is too large to upload.");
      setImageDataUrl(encoded);
      setPhotoName(file.name);
    } catch {
      setPhotoError(isArabic ? "تعذرت معالجة الصورة. جرّب صورة أخرى أصغر." : "The photo could not be prepared. Try a smaller image.");
    }
  };

  const submitForm = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token || rating < 1 || body.trim().length < 10 || submit.isPending) return;
    submit.mutate();
  };

  const inviteError = invitation.error;
  const isExpired = inviteError instanceof ApiClientError && inviteError.status === 410;
  const isAlreadyUsed = inviteError instanceof ApiClientError && inviteError.status === 409;

  return (
    <main className="review-submission container" dir={isArabic ? "rtl" : "ltr"}>
      <Seo title={isArabic ? "تقييم مشترياتك | QLeaves" : "Review your purchase | QLeaves"} description={isArabic ? "شارك تجربتك مع نباتك من QLeaves." : "Share your experience with your QLeaves plant."} path="/review" noIndex />
      <div className="review-submission__panel">
        <p className="eyebrow">QLeaves · {isArabic ? "تجربة العملاء" : "Customer care"}</p>
        <h1>{isArabic ? "شاركنا رأيك في طلبك" : "How was your order?"}</h1>

        {!tokenRead ? (
          <p role="status">{isArabic ? "جارٍ التحقق من رابط الدعوة…" : "Checking your private invitation…"}</p>
        ) : !token ? (
          <div className="review-submission__notice" role="status">
            <h2>{isArabic ? "رابط الدعوة الخاص مطلوب" : "Your private review link is required"}</h2>
            <p>{isArabic ? "يمكنك تقييم المنتج بعد تسليمه باستخدام رابط الدعوة المرسل إلى بريدك الإلكتروني. افتح الرابط من رسالة QLeaves لإرسال تقييمك دون إنشاء حساب." : "Reviews are available after delivery through the private invitation sent to your order email. Open that QLeaves email link to submit without creating an account."}</p>
          </div>
        ) : invitation.isPending ? (
          <p role="status">{isArabic ? "جارٍ تحميل تفاصيل الطلب…" : "Loading your order plants…"}</p>
        ) : invitation.isError ? (
          <div className="review-submission__notice" role="alert">
            <h2>{isExpired ? (isArabic ? "انتهت صلاحية الرابط" : "This invitation has expired") : isAlreadyUsed ? (isArabic ? "تم إرسال تقييمك مسبقًا" : "This review was already submitted") : (isArabic ? "تعذر التحقق من الرابط" : "This invitation could not be verified")}</h2>
            <p>{isExpired ? (isArabic ? "لأمان حسابك، لا يمكن استخدام هذا الرابط مرة أخرى. تواصل مع QLeaves للمساعدة." : "This private link can no longer be used. Contact QLeaves for help.") : isAlreadyUsed ? (isArabic ? "شكرًا لمشاركة تجربتك. لا يمكن إرسال أكثر من تقييم واحد لكل طلب." : "Thank you for sharing your experience. Only one review is allowed per order.") : friendlyError(inviteError, isArabic ? "ar" : "en")}</p>
          </div>
        ) : success ? (
          <div className="review-submission__success" role="status">
            <span aria-hidden="true">✓</span>
            <h2>{isArabic ? "شكرًا لمشاركة تجربتك" : "Thank you for your review"}</h2>
            <p>{isArabic ? "تم استلام تقييمك وهو بانتظار مراجعة فريق QLeaves قبل نشره." : "Your review has been received and is waiting for the QLeaves team to moderate it before publication."}</p>
          </div>
        ) : invitation.data ? (
          <form className="review-submission__form" onSubmit={submitForm}>
            <div className="review-submission__products">
              {invitation.data.products.map((product) => (
                <div className="review-submission__product" key={product.slug}>
                  {product.imageUrl ? <img src={product.imageUrl} alt={isArabic && product.nameAr ? product.nameAr : product.name} /> : <span aria-hidden="true">🌿</span>}
                  <div>
                    <strong>{isArabic && product.nameAr ? product.nameAr : product.name}</strong>
                    <small>{isArabic ? `الكمية: ${product.quantity}` : `Qty: ${product.quantity}`}</small>
                  </div>
                </div>
              ))}
            </div>
            <p className="review-submission__order-note">
              {isArabic
                ? `التقييم باسم ${invitation.data.customerName} — سيتم إرسال تقييم واحد لهذا الطلب وسيظهر على صفحات النباتات المشتراة.`
                : `Reviewing as ${invitation.data.customerName} — submit one review for your order; it will appear on each purchased plant page.`}
            </p>
            <fieldset className="review-submission__rating">
              <legend>{isArabic ? "كيف تقيّم طلبك؟" : "How would you rate your order?"}</legend>
              <div role="radiogroup" aria-label={isArabic ? "تقييم من نجمة إلى خمس نجوم" : "Rating from one to five stars"}>
                {STARS.map(value => <button key={value} type="button" role="radio" aria-checked={rating === value} aria-label={isArabic ? `${value} نجوم` : `${value} ${value === 1 ? "star" : "stars"}`} onClick={() => setRating(value)}>{rating >= value ? "★" : "☆"}</button>)}
              </div>
            </fieldset>
            <label className="review-submission__label" htmlFor="review-body">{isArabic ? "اكتب تجربتك" : "Your review"}</label>
            <textarea id="review-body" value={body} onChange={event => setBody(event.target.value)} minLength={10} maxLength={600} rows={5} required placeholder={isArabic ? "كيف وصل النبات؟ وكيف يبدو بعد استلامه؟" : "How did the plant arrive? How is it doing now?"} />
            <div className="review-submission__counter">{body.length}/600</div>
            <label className="review-submission__label" htmlFor="review-photo">{isArabic ? "إضافة صورة (اختياري)" : "Add a photo (optional)"}</label>
            <input id="review-photo" type="file" accept="image/png,image/jpeg,image/webp" onChange={event => void choosePhoto(event.target.files?.[0])} />
            {photoName ? <p className="review-submission__photo-name">{photoName} <button type="button" onClick={() => { setImageDataUrl(undefined); setPhotoName(""); }}>× {isArabic ? "إزالة" : "Remove"}</button></p> : null}
            {photoError ? <p className="review-submission__error" role="alert">{photoError}</p> : null}
            {submit.isError ? <p className="review-submission__error" role="alert">{friendlyError(submit.error, isArabic ? "ar" : "en")}</p> : null}
            <button className="button button-primary review-submission__submit" type="submit" disabled={rating < 1 || body.trim().length < 10 || submit.isPending}>
              {submit.isPending ? (isArabic ? "جارٍ الإرسال…" : "Submitting…") : (isArabic ? "إرسال التقييم" : "Submit review")}
            </button>
            <p className="review-submission__privacy">{isArabic ? "لن يظهر تقييمك للعامة إلا بعد مراجعته ونشره من فريق QLeaves." : "Your review stays private until the QLeaves team has reviewed and published it."}</p>
          </form>
        ) : null}
      </div>
    </main>
  );
}
