import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import { LocalizedLink as Link } from "../../app/localized-links";
import { useSiteLanguage, useStoreSettings } from "../../app/providers";
import { productApi } from "./product-api";
import { localizeProduct } from "./localize-product";
import { categoryName, findShopCategory } from "./shop-categories";
import { AddToCartButton } from "../cart/AddToCartButton";
import { ProductCard } from "./ProductCard";
import { whatsappLink } from "../../content/contact";
import { PlantCare, careRows } from "./PlantCare";
import { ProductReviewsSection } from "../reviews/ProductReviewsSection";
import { reviewApi } from "../reviews/review-api";
import { sizeFacts } from "./size-facts";
import { WhatsAppIcon } from "../../components/icons";
import { Seo } from "../../components/Seo";
import { ProductImage } from "../../components/ProductImage";
import "./product-detail.css";
import { friendlyError } from "../../lib/friendly-error";
import { ApiClientError } from "../../lib/api-error";
import { useCatalogue } from "./catalogue-client";
import { catalogueProductToDetail } from "./catalogue-view";
import { ProductGallery, ProductPrice, careLabels, forSale, isStartingPrice, StartingPriceNotice } from "./product-presentation";

import { hasArabicProductCopy, localizedPath } from "../../../../api/src/lib/public-language";

function ProductStateSeo({ slug, isArabic, state }: { slug: string; isArabic: boolean; state: "loading" | "error" | "missing" }) {
  const title = state === "missing" ? (isArabic ? "الصفحة غير موجودة" : "Page not found")
    : state === "loading" ? (isArabic ? "تفاصيل النبات" : "Plant details")
    : (isArabic ? "تفاصيل النبات غير متاحة مؤقتًا" : "Plant details temporarily unavailable");
  const description = state === "missing" ? (isArabic ? "هذه الصفحة غير موجودة." : "This page does not exist.")
    : state === "loading" ? (isArabic ? "جارٍ تحميل تفاصيل النبات." : "Plant details are loading.")
    : (isArabic ? "يرجى المحاولة مرة أخرى." : "Please try again shortly.");
  return <Seo title={title} description={description} path={"/plants/" + encodeURIComponent(slug)}
    noIndex={state === "missing"} preserveInitial={state === "loading"} />;
}

export function ProductPage() {
  const { content, language, isArabic } = useSiteLanguage();
  const settings = useStoreSettings();
  const orderingEnabled = settings.data?.orderingEnabled ?? true;
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const fallbackSlug = slug ?? "unknown";

  const {
    data: requestedProduct,
    isPending,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["product", fallbackSlug, language],
    queryFn: ({ signal }) => productApi.detail(`${encodeURIComponent(fallbackSlug)}?lang=${language}`, signal),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    refetchInterval: (query) => query.state.error instanceof ApiClientError && query.state.error.status === 404
      ? false : query.state.status === "error" ? 15_000 : 60_000,
    retryDelay: (attempt) => 500 * 2 ** attempt + Math.random() * 250,
  });
  const liveProduct = requestedProduct?.slug === fallbackSlug ? requestedProduct : undefined;
  const identityMismatch = Boolean(requestedProduct && !liveProduct);
  const notFound = error instanceof ApiClientError && error.status === 404;
  const catalogue = useCatalogue(!notFound && !liveProduct);
  const savedProduct = catalogue.data?.products.find((item) => item.slug === fallbackSlug && Array.isArray(item.media));
  const product = notFound ? undefined : liveProduct ?? (savedProduct ? catalogueProductToDetail(savedProduct) : undefined);
  const showingSaved = Boolean(product && (!liveProduct || isError));
  const related = useQuery({
    queryKey: ["products", { category: product?.category, page: 1, lang: language, related: true }],
    queryFn: () => productApi.list({ category: product!.category, page: 1, lang: language }),
    enabled: Boolean(liveProduct?.category) && !notFound && !showingSaved,
    staleTime: 300_000,
  });
  const productReviews = useQuery({
    queryKey: ["product-reviews", liveProduct?.id],
    queryFn: ({ signal }) => reviewApi.product(liveProduct!.id, signal),
    enabled: Boolean(liveProduct?.id) && !showingSaved,
    staleTime: 60_000,
    retry: 1,
  });

  if (!product && !notFound && (isPending || catalogue.isFetching)) {
    return (
      <><ProductStateSeo slug={fallbackSlug} isArabic={isArabic} state="loading" />
      <p data-testid="product-loading" className="product-detail">
        {isArabic ? "جارٍ تحميل النبات…" : "Loading plant…"}
      </p></>
    );
  }

  if (!product && (isError || identityMismatch) && !notFound) {
    return (
      <><ProductStateSeo slug={fallbackSlug} isArabic={isArabic} state="error" />
      <section className="product-detail" data-testid="product-error">
        <p role="alert">
          {friendlyError(error, language)}
        </p>
        <div style={{ display: "flex", gap: "12px", marginTop: "12px" }}>
          <button type="button" className="button button-primary" onClick={() => { void refetch(); void catalogue.refetch(); }} data-testid="product-retry">
            {content.errors.retry}
          </button>
          <button type="button" className="button button-secondary" onClick={() => navigate(-1)}>
            {content.common.back}
          </button>
        </div>
      </section></>
    );
  }

  if (!product) {
    return (
      <section className="product-detail" data-testid="product-not-found">
        <ProductStateSeo slug={fallbackSlug} isArabic={isArabic} state="missing" />
        <h1>{content.errors.retryFailed}</h1>
        <Link to="/shop">{content.catalog.noResults}</Link>
      </section>
    );
  }

  const primaryImage = product.media[0] ?? product.image;
  const care = careLabels(isArabic);
  const localized = localizeProduct(product, isArabic);
  const translated = hasArabicProductCopy(product);
  const productPath = `/plants/${encodeURIComponent(product.slug)}`;
  const productUrl = `https://qleaves.qa${localizedPath(productPath, translated ? language : "en")}`;
  const images = [...new Set((product.media.length ? product.media : product.image ? [product.image] : []).map(media => new URL(media.url, "https://qleaves.qa").toString()))];
  const categoryTrail = [findShopCategory(product.categoryParent), findShopCategory(product.category)]
    .filter((value, index, all) => value && all.findIndex(item => item?.key === value.key) === index);
  const facts = sizeFacts(product, isArabic);
  const structuredFacts = [
    ...(product.scientificName ? [{ "@type": "PropertyValue", name: care.titles.botanical, value: product.scientificName }] : []),
    ...facts.map(fact => ({ "@type": "PropertyValue", name: fact.label, value: fact.value })),
    ...careRows(product, isArabic).map(row => ({ "@type": "PropertyValue", name: row.label, value: row.value })),
  ];
  const breadcrumbItems = [
    { name: content.nav.shop, item: `https://qleaves.qa${localizedPath("/shop", language)}` },
    ...categoryTrail.flatMap(category => category ? [{ name: categoryName(category.key, language), item: `https://qleaves.qa${localizedPath(`/shop?category=${encodeURIComponent(category.key)}`, language)}` }] : []),
    { name: localized.name, item: productUrl },
  ].map((item, index) => ({ "@type": "ListItem", position: index + 1, ...item }));
  return (
    <article className="product-detail container" data-testid="product-page">
      {showingSaved ? <ProductStateSeo slug={fallbackSlug} isArabic={isArabic} state={isPending ? "loading" : "error"} /> : <Seo
        title={`${localized.name} ${isArabic ? "في قطر" : "in Qatar"}`}
        description={localized.description}
        path={productPath}
        translated={translated}
        image={primaryImage?.url}
        structuredData={[{
          "@context": "https://schema.org",
          "@type": "Product",
          "@id": `https://qleaves.qa${productPath}#product`,
          url: productUrl,
          name: localized.name,
          description: localized.description,
          ...(images.length ? { image: images } : {}),
          ...(findShopCategory(product.category) ? { category: localized.category } : {}),
          ...(!showingSaved && productReviews.data?.summary.reviewCount ? {
            aggregateRating: { "@type": "AggregateRating", ratingValue: Number(productReviews.data.summary.averageRating.toFixed(1)), reviewCount: productReviews.data.summary.reviewCount, bestRating: 5, worstRating: 1 },
            review: productReviews.data.items.slice(0, 3).map(review => ({ "@type": "Review", author: { "@type": "Person", name: review.customerName }, reviewBody: review.body, ...(review.reviewedAt ? { datePublished: review.reviewedAt } : {}), reviewRating: { "@type": "Rating", ratingValue: review.rating, bestRating: 5, worstRating: 1 } })),
          } : {}),
          ...(!showingSaved && structuredFacts.length ? { additionalProperty: structuredFacts } : {}),
          ...(settings.data?.orderingEnabled === true && !showingSaved && forSale(product) ? {
            offers: {
              ...(isStartingPrice(product) ? { "@type": "AggregateOffer", lowPrice: product.priceQar } : { "@type": "Offer", price: product.priceQar }),
              priceCurrency: "QAR",
              url: productUrl,
            },
          } : {}),
        }, { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: breadcrumbItems }]}
      />}
      <nav className="product-detail__crumbs" aria-label={isArabic ? "مسار التنقل" : "Breadcrumb"}>
        <Link to="/shop">{content.nav.shop}</Link>
        {product.categoryParent ? <><span aria-hidden="true">/</span><Link to={`/shop?category=${encodeURIComponent(product.categoryParent)}`}>{categoryName(product.categoryParent, isArabic ? "ar" : "en")}</Link></> : null}
        <span aria-hidden="true">/</span>
        <Link to={product.category ? `/shop?category=${encodeURIComponent(product.category)}` : "/shop"}>{localized.category}</Link>
      </nav>
      {showingSaved && isError ? (
        <div className="product-detail__saved" role="status" data-testid="product-saved">
          {isArabic ? "نعرض معلومات محفوظة. نؤكد السعر والتوفر عند إتمام الطلب." : "Showing saved details. Price and availability are confirmed at checkout."}
        </div>
      ) : null}
      <div className="product-detail__main">
      <div className="product-detail__media">
      {product.media.length > 0 ? (
        <ProductGallery media={product.media} alt={isArabic ? localized.name : primaryImage?.altText || localized.name} isArabic={isArabic} />
      ) : (
        <ProductImage
          media={primaryImage}
          alt={isArabic ? localized.name : primaryImage?.altText || localized.name}
          preferredPurpose="detail"
          className="product-detail__image"
          data-testid="product-image"
          loading="eager"
          decoding="async"
          sizes="(max-width: 900px) 100vw, 50vw"
          fetchPriority="high"
        />
      )}
      </div>

      <div className="product-detail__meta">
        <p className="eyebrow">{localized.category}</p>
        <h1 className="product-detail__name" data-testid="product-name">
          {localized.name}
        </h1>
        {orderingEnabled ? (
          <p className="product-detail__price" data-testid="product-price">
            <ProductPrice priceQar={product.priceQar} isArabic={isArabic} from={isStartingPrice(product)} />
          </p>
        ) : null}
        {orderingEnabled && product.priceQar > 0 && isStartingPrice(product) ? <StartingPriceNotice isArabic={isArabic} /> : null}
        {orderingEnabled && product.priceQar > 0 ? <p className="product-detail__availability">{isArabic ? "متاح للطلب" : "Available to order"}</p> : null}
        <p className="product-detail__description">
          {localized.description}
        </p>

        <ul className="product-detail__facts" data-testid="care-facts">
          <li>
            <span>{content.product.category}:</span> {localized.category}
          </li>
          {product.scientificName ? (
            <li>
              <span>{care.titles.botanical}:</span> <i lang="la" dir="ltr">{product.scientificName}</i>
            </li>
          ) : null}
          {facts.map((fact) => (
            <li key={fact.key} data-fact={fact.key}>
              <span>{fact.label}:</span> {fact.value}
            </li>
          ))}
        </ul>
        {orderingEnabled && forSale(product) ? <AddToCartButton product={product} className="product-detail__cart" /> : null}
        <a className="product-detail__ask" href={whatsappLink(isArabic ? `مرحبًا، أود الاستفسار عن ${localized.name}` : `Hi, I'd like to ask about ${product.name}`)} target="_blank" rel="noreferrer">
          <WhatsAppIcon /> {isArabic ? "اسأل عن هذا النبات" : "Ask about this plant"}
        </a>
      </div>
      </div>

      <PlantCare product={product} isArabic={isArabic} />
      {!showingSaved ? <ProductReviewsSection data={productReviews.data} isLoading={productReviews.isLoading} isError={productReviews.isError} onRetry={() => void productReviews.refetch()} isArabic={isArabic} /> : null}

      {related.data && related.data.items.some((item) => item.id !== product.id) ? (
        <section className="product-detail__related" aria-labelledby="related-heading">
          <h2 id="related-heading">{isArabic ? "قد يعجبك أيضًا" : "You may also like"}</h2>
          <ul className="product-grid">
            {related.data.items.filter((item) => item.id !== product.id).slice(0, 4).map((item) => (
              <ProductCard key={item.id} product={item} orderingEnabled={orderingEnabled} headingLevel={3} />
            ))}
          </ul>
        </section>
      ) : null}
    </article>
  );
}
