import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useSiteLanguage, useStoreSettings } from "../../app/providers";
import { productApi } from "./product-api";
import { localizeProduct } from "./localize-product";
import { categoryName } from "./shop-categories";
import { AddToCartButton } from "../cart/AddToCartButton";
import { ProductCard } from "./ProductCard";
import { whatsappLink } from "../../content/contact";
import { PlantCare } from "./PlantCare";
import { sizeFacts } from "./size-facts";
import { WhatsAppIcon } from "../../components/icons";
import { Seo } from "../../components/Seo";
import { ProductImage } from "../../components/ProductImage";
import "./product-detail.css";
import { friendlyError } from "../../lib/friendly-error";
import { ApiClientError } from "../../lib/api-error";
import { useCatalogue } from "./catalogue-client";
import { catalogueProductToDetail } from "./catalogue-view";
import { ProductGallery, ProductPrice, careLabels, forSale } from "./product-presentation";

export function ProductPage() {
  const { content, language, isArabic } = useSiteLanguage();
  const settings = useStoreSettings();
  const orderingEnabled = settings.data?.orderingEnabled ?? true;
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const fallbackSlug = slug ?? "unknown";

  const {
    data: liveProduct,
    isPending,
    isError,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ["product", fallbackSlug, language],
    queryFn: ({ signal }) => productApi.detail(`${encodeURIComponent(fallbackSlug)}?lang=${language}`, signal),
    staleTime: 300_000,
    refetchOnWindowFocus: true,
    retryDelay: (attempt) => 500 * 2 ** attempt + Math.random() * 250,
  });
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

  if (!product && !notFound && (isPending || catalogue.isFetching)) {
    return (
      <p data-testid="product-loading" className="product-detail">
        {isArabic ? "جارٍ تحميل النبات…" : "Loading plant…"}
      </p>
    );
  }

  if (!product && isError && !notFound) {
    return (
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
      </section>
    );
  }

  if (!product) {
    return (
      <section className="product-detail" data-testid="product-not-found">
        <h1>{content.errors.retryFailed}</h1>
        <Link to="/shop">{content.catalog.noResults}</Link>
      </section>
    );
  }

  const primaryImage = product.media[0] ?? product.image;
  const care = careLabels(isArabic);
  const localized = localizeProduct(product, isArabic);
  return (
    <article className="product-detail container" data-testid="product-page">
      <Seo
        title={localized.name}
        description={localized.description}
        path={`/plants/${product.slug}`}
        image={primaryImage?.url}
        structuredData={{
          "@context": "https://schema.org",
          "@type": "Product",
          name: localized.name,
          description: localized.description,
          image: product.media.map((media) => new URL(media.url, "https://qleaves.qa").toString()),
          ...(orderingEnabled && !showingSaved && forSale(product) ? {
            offers: {
              "@type": "Offer",
              priceCurrency: "QAR",
              price: product.priceQar,
              availability: product.inStock ? "https://schema.org/InStock" : "https://schema.org/BackOrder",
              url: `https://qleaves.qa/plants/${product.slug}`,
            },
          } : {}),
        }}
      />
      <nav className="product-detail__crumbs" aria-label={isArabic ? "مسار التنقل" : "Breadcrumb"}>
        <Link to="/shop">{content.nav.shop}</Link>
        {product.categoryParent ? <><span aria-hidden="true">/</span><Link to={`/shop?category=${encodeURIComponent(product.categoryParent)}`}>{categoryName(product.categoryParent, isArabic ? "ar" : "en")}</Link></> : null}
        <span aria-hidden="true">/</span>
        <Link to={product.category ? `/shop?category=${encodeURIComponent(product.category)}` : "/shop"}>{localized.category}</Link>
      </nav>
      {showingSaved ? (
        <div className="product-detail__saved" role="status" data-testid="product-saved">
          {isArabic ? "نعرض معلومات محفوظة. نؤكد السعر والتوفر عند إتمام الطلب." : "Showing saved details. Price and availability are confirmed at checkout."}
          {" "}
          <button type="button" className="button button-secondary" disabled={isFetching} onClick={() => { void refetch(); }}>
            {content.errors.retry}
          </button>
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
            <ProductPrice priceQar={product.priceQar} compareAtPriceQar={product.compareAtPriceQar} isArabic={isArabic} />
          </p>
        ) : null}
        {orderingEnabled ? (
          <p
            className="product-detail__stock"
            data-testid={product.inStock ? "in-stock" : "out-of-stock"}
          >
            {product.inStock ? content.product.inStock : forSale(product) ? (isArabic ? "متاح للطلب، رهن تأكيد التوفر" : "Available to order, subject to confirmation") : content.product.outOfStock}
          </p>
        ) : null}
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
          {sizeFacts(product, isArabic).map((fact) => (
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
