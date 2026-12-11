import { useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useSiteLanguage } from "../../app/providers";
import { prefetchRoute } from "../../app/route-modules";
import { ProductImage } from "../../components/ProductImage";
import { AddToCartButton } from "../cart/AddToCartButton";
import { localizeProduct } from "./localize-product";
import { useCardDetails } from "./use-card-details";
import { SHOP_SPACES } from "../../../../api/src/lib/shop-spaces";
import { productExcerpt } from "../../../../api/src/lib/product-excerpt";
import type { ProductMedia, ProductSummary } from "./product-types";
import { ProductPrice, forSale } from "./product-presentation";
import { PhotoCrossfade } from "./PhotoCrossfade";
import { useAutoAdvance } from "./photo-autoplay";
import { distinctPhotos } from "./product-photos";
import { useReducedMotion } from "../../lib/use-reduced-motion";

const CARD_PHOTO_MS = 3_600;
const CARD_SIZES = "(max-width: 520px) 50vw, (max-width: 1024px) 33vw, 280px";

function orientationOf(media: ProductMedia | undefined): "portrait" | "square" {
  return media?.width && media?.height && media.width / media.height < 0.9 ? "portrait" : "square";
}

/** A card's photographs: the first at once, then the others by crossfade while the card is on screen. */
function CardPhotos({ photos, alt, eager, paused, startPhoto = 0 }: { photos: ProductMedia[][]; alt: string; eager: boolean; paused: boolean; startPhoto?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(() => startPhoto % photos.length);
  // Save-data connections keep one photograph. Other visitors get at most one speculative fetch per transition.
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  const conserve = Boolean(connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType ?? ""));
  const warmed = useRef<{ url: string; image: HTMLImageElement } | null>(null);
  useAutoAdvance(box, { enabled: photos.length > 1 && !reduced && !conserve && !paused, periodMs: CARD_PHOTO_MS,
    prepare: () => {
      const next = photos[(index + 1) % photos.length];
      const url = (next.find(item => item.purpose === "catalog") ?? next[0])?.url;
      if (!url || warmed.current?.url === url) return;
      const image = new Image();
      image.fetchPriority = "low";
      image.decoding = "async";
      image.src = url;
      warmed.current = { url, image };
    },
    advance: () => setIndex((current) => (current + 1) % photos.length) });
  return (
    <div ref={box} className="product-card__photos" data-photos={photos.length}>
      <PhotoCrossfade catalogueOnly photos={photos} index={index} alt={alt} loading={eager ? "eager" : "lazy"} sizes={CARD_SIZES} />
    </div>
  );
}

export function ProductCard({
  product,
  orderingEnabled,
  headingLevel = 2,
  eager = false,
  startPhoto = 0,
}: {
  product: ProductSummary;
  orderingEnabled: boolean;
  headingLevel?: 2 | 3;
  eager?: boolean;
  /** Which of the product's photographs the card opens on (the homepage varies it). */
  startPhoto?: number;
}) {
  const { content, language, isArabic } = useSiteLanguage();
  const localized = localizeProduct(product, isArabic);
  const description = productExcerpt(localized.description);
  const placement = ({ indoor: isArabic ? "داخل المنزل" : "Indoors", outdoor: isArabic ? "خارج المنزل" : "Outdoors", "indoor-outdoor": isArabic ? "داخل المنزل وخارجه" : "Indoors or outdoors" } as Record<string, string>)[product.placement ?? ""];
  const suitability = [placement, ...SHOP_SPACES.filter(space => product.spaces?.includes(space.key)).map(space => isArabic ? space.ar : space.en)].filter(Boolean).join(isArabic ? "، " : " · ");
  const detailsId = useId();
  const hasDetails = Boolean(description || suitability);
  const details = useCardDetails(hasDetails, detailsId);
  const Heading = headingLevel === 2 ? "h2" : "h3";
  // Up to three different photographs (the same picture is never shown twice).
  const photos = distinctPhotos(product.media?.length ? product.media : product.image ? [product.image] : []);
  const alt = isArabic ? localized.name : product.image?.altText || localized.name;

  // Warm route code only; card details already arrive in the shared catalogue.
  function prefetch() {
    prefetchRoute(`/plants/${product.slug}`);
  }

  return (
    <li className="product-card" dir={isArabic ? "rtl" : "ltr"} lang={language} data-details-open={details.open || undefined} {...details.handlers} onMouseEnter={prefetch}>
      <div className="product-card__visual">
      <div className="product-card__media" data-orientation={orientationOf((photos[0] ?? []).find((item) => item.purpose === "catalog") ?? photos[0]?.[0])}>
        {photos.length > 1 ? (
          <CardPhotos photos={photos} alt={alt} eager={eager} paused={details.open} startPhoto={startPhoto} />
        ) : (
          <ProductImage catalogueOnly media={photos[0] ?? product.image} alt={alt} loading={eager ? "eager" : "lazy"} sizes={CARD_SIZES} />
        )}
        {orderingEnabled && forSale(product) && product.compareAtPriceQar && product.compareAtPriceQar > product.priceQar ? (
          <span className="product-card__badge product-card__badge--offer">{isArabic ? "عرض" : "Offer"}</span>
        ) : null}
      </div>
      </div>
      <Heading className="product-card__name" title={localized.name}>
        <Link to={`/plants/${product.slug}`} className="product-card__link" data-testid={`view-${product.slug}`} aria-describedby={details.open ? detailsId : undefined}>
          {localized.name}
        </Link>
      </Heading>
      {/* Pinned to the card bottom so prices and buttons line up across a row. */}
      {product.heightCm ? <p className="product-card__size">{isArabic ? `الارتفاع نحو ${product.heightCm} سم` : `About ${product.heightCm} cm tall`}</p> : null}
      <div className={`product-card__footer${orderingEnabled ? " product-card__footer--ordering" : ""}`}>
        <div className="product-card__meta">
          <span className="product-card__category">{localized.category}</span>
          {orderingEnabled ? <ProductPrice className="product-card__price" priceQar={product.priceQar} compareAtPriceQar={product.compareAtPriceQar} isArabic={isArabic} /> : null}
        </div>
        {orderingEnabled && forSale(product) ? <AddToCartButton product={product} className="product-card__cart" /> : null}
      </div>
      {hasDetails ? <>
        <button type="button" className="product-card__disclosure" aria-expanded={details.open} aria-controls={detailsId} onClick={details.toggle} aria-label={isArabic ? "تفاصيل النبات" : "Plant details"}>
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="m5 8 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <div id={detailsId} className="product-card__details" role="region" aria-label={isArabic ? "تفاصيل النبات" : "Plant details"} hidden={!details.open}>
          {description ? <p>{description}</p> : null}
          {suitability ? <p className="product-card__suitability"><strong>{isArabic ? "المكان المناسب: " : "Suited to: "}</strong>{suitability}</p> : null}
        </div>
      </> : null}
    </li>
  );
}
