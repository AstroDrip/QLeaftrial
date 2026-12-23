import { useMemo, useState, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import type { ProductReviewsResponse } from "./review-types";
import { ReviewPattern } from "./ReviewPattern";
import "./product-reviews.css";

type Props = {
  data?: ProductReviewsResponse;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  isArabic: boolean;
};

const PAGE_SIZE = 3;
const STAR_VALUES = [1, 2, 3, 4, 5] as const;

function Stars({ rating, isArabic }: { rating: number; isArabic: boolean }) {
  return (
    <span className="product-review-stars" role="img" aria-label={isArabic ? `${rating} من 5 نجوم` : `${rating} out of 5 stars`}>
      {STAR_VALUES.map(value => <span key={value} aria-hidden="true" className={value <= rating ? "is-filled" : ""}>★</span>)}
    </span>
  );
}

export function ProductReviewsSection({ data, isLoading, isError, onRetry, isArabic }: Props) {
  const [page, setPage] = useState(0);
  const [touchStart, setTouchStart] = useState<number | null>(null);
  const items = data?.items ?? [];
  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const visible = useMemo(() => items.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE), [items, page]);
  const summary = data?.summary;
  const count = summary?.reviewCount ?? 0;
  const emptyCopy = isArabic ? "لا توجد تقييمات لهذا النبات بعد. كن أول من يشارك تجربته بعد استلام طلبك." : "No reviews for this plant yet. Be the first to share your experience after receiving your order.";

  const move = (direction: -1 | 1) => setPage(current => Math.min(totalPages - 1, Math.max(0, current + direction)));
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "ArrowLeft") { event.preventDefault(); move(isArabic ? 1 : -1); }
    if (event.key === "ArrowRight") { event.preventDefault(); move(isArabic ? -1 : 1); }
  };

  return (
    <section className="product-reviews" id="product-reviews" aria-labelledby="product-reviews-heading" dir={isArabic ? "rtl" : "ltr"}>
      <ReviewPattern />
      <div className="container product-reviews__inner">
        <header className="product-reviews__heading">
          <div>
            <p className="eyebrow">{isArabic ? "آراء العملاء" : "Customer notes"}</p>
            <h2 id="product-reviews-heading">{isArabic ? "ماذا يقول العملاء عن هذا النبات؟" : "What customers say about this plant"}</h2>
            <p>{isArabic ? "تقييمات العملاء المنشورة من الطلبات المكتملة والمشترين السابقين." : "Published customer reviews from verified orders and past buyers."}</p>
          </div>
          <div className="product-reviews__summary" aria-live="polite">
            <strong>{count ? (summary?.averageRating ?? 0).toFixed(1) : "—"}</strong>
            <Stars rating={Math.round(summary?.averageRating ?? 0)} isArabic={isArabic} />
            <span>{isArabic ? `${count} تقييم` : `${count} ${count === 1 ? "review" : "reviews"}`}</span>
          </div>
        </header>

        {count > 0 && summary ? (
          <div className="product-reviews__content">
            <div className="product-reviews__distribution" aria-label={isArabic ? "توزيع التقييمات" : "Rating distribution"}>
              <h3>{isArabic ? "توزيع النجوم" : "Rating breakdown"}</h3>
              {([...STAR_VALUES].reverse()).map(star => {
                const amount = summary.distribution[star] ?? 0;
                const percent = count ? amount / count * 100 : 0;
                return (
                  <div className="product-reviews__bar-row" key={star}>
                    <span>{star} ★</span>
                    <span className="product-reviews__bar" aria-hidden="true"><i style={{ width: `${percent}%` }} /></span>
                    <span className="product-reviews__bar-count">{amount}</span>
                  </div>
                );
              })}
              <p>{isArabic ? "يحتسب المتوسط من جميع التقييمات المنشورة." : "The average includes every published rating, positive or negative."}</p>
              <Link className="product-reviews__cta" to="/review">{isArabic ? "قيّم هذا النبات" : "Rate this plant"}<span aria-hidden="true">↗</span></Link>
              <small>{isArabic ? "يتطلب رابط دعوة خاصًا بعد التسليم." : "A private invitation link is required after delivery."}</small>
            </div>

            <div className="product-reviews__feed" onKeyDown={onKeyDown} onTouchStart={event => setTouchStart(event.changedTouches[0]?.clientX ?? null)} onTouchEnd={event => {
              if (touchStart === null) return;
              const end = event.changedTouches[0]?.clientX;
              if (end !== undefined) {
                const delta = end - touchStart;
                if (Math.abs(delta) > 50) move((delta < 0 ? 1 : -1) * (isArabic ? -1 : 1) as -1 | 1);
              }
              setTouchStart(null);
            }} tabIndex={0} aria-label={isArabic ? "تقييمات العملاء، استخدم الأسهم للتنقل" : "Customer reviews, use arrow keys to navigate"}>
              <div className="product-reviews__cards" aria-live="polite">
                {visible.map(review => (
                  <article className="product-review-card" key={review.id}>
                    <div className="product-review-card__top">
                      <Stars rating={review.rating} isArabic={isArabic} />
                      {review.verifiedPurchase ? <span className="product-review-card__verified">✓ {isArabic ? "شراء موثّق" : "Verified purchase"}</span> : null}
                    </div>
                    <blockquote>{review.body}</blockquote>
                    {review.imageUrl ? <a className="product-review-card__photo" href={review.imageUrl} target="_blank" rel="noreferrer"><img src={review.imageUrl} alt={isArabic ? "صورة أرفقها العميل" : "Photo shared by the customer"} loading="lazy" /></a> : null}
                    <footer>
                      <strong>{review.customerName}</strong>
                      <time dateTime={review.reviewedAt}>{new Date(`${review.reviewedAt}T00:00:00`).toLocaleDateString(isArabic ? "ar-QA" : "en-QA", { year: "numeric", month: "short", day: "numeric" })}</time>
                    </footer>
                  </article>
                ))}
              </div>
              {totalPages > 1 ? (
                <div className="product-reviews__controls">
                  <span>{isArabic ? `${page + 1} / ${totalPages}` : `${page + 1} of ${totalPages}`}</span>
                  <div>
                    <button type="button" onClick={() => move(-1)} disabled={page === 0} aria-label={isArabic ? "التقييمات السابقة" : "Previous reviews"}>←</button>
                    <button type="button" onClick={() => move(1)} disabled={page >= totalPages - 1} aria-label={isArabic ? "التقييمات التالية" : "Next reviews"}>→</button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        ) : isLoading ? (
          <p className="product-reviews__state" role="status">{isArabic ? "جارٍ تحميل التقييمات…" : "Loading reviews…"}</p>
        ) : isError ? (
          <div className="product-reviews__state" role="alert">
            <p>{isArabic ? "تعذر تحميل التقييمات." : "Reviews could not be loaded."}</p>
            <button type="button" onClick={onRetry}>{isArabic ? "إعادة المحاولة" : "Try again"}</button>
          </div>
        ) : (
          <div className="product-reviews__state">
            <p>{emptyCopy}</p>
            <Link className="product-reviews__cta" to="/review">{isArabic ? "قيّم هذا النبات" : "Rate this plant"}<span aria-hidden="true">↗</span></Link>
            <small>{isArabic ? "افتح رابط الدعوة الخاص الذي يصلك بعد التسليم." : "Open the private invitation sent after delivery."}</small>
          </div>
        )}
      </div>
    </section>
  );
}
