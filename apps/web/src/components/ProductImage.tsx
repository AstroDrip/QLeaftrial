import type { ImgHTMLAttributes } from "react";
import { FallbackImage } from "./FallbackImage";
import { ProductImagePlaceholder } from "./ProductImagePlaceholder";
import type { ProductMedia } from "../features/catalog/product-types";
import { readCatalogueCrop, catalogueCropStyle } from "../../../api/src/lib/photo-framing";

type ProductImageProps = Omit<
  ImgHTMLAttributes<HTMLImageElement>,
  "src" | "srcSet" | "width" | "height"
> & {
  media: ProductMedia[] | ProductMedia | null;
  alt: string;
  preferredPurpose?: "catalog" | "detail";
  fallbackSrc?: string;
  /** Cards use the bounded catalogue asset; detail pages keep responsive selection. */
  catalogueOnly?: boolean;
};

function hasDimensions(media: ProductMedia | undefined): media is ProductMedia & { width: number; height: number } {
  return Boolean(media && media.width && media.height);
}

// Photos taken upright (a plant shot top to bottom) keep their own proportions on cards and the product
// page instead of being cut to a square, which would clip the canopy or the pot.
function orientationOf(media: ProductMedia | undefined): "portrait" | undefined {
  return hasDimensions(media) && media.width / media.height < 0.9 ? "portrait" : undefined;
}

export function ProductImage({
  media,
  alt,
  preferredPurpose = "catalog",
  fallbackSrc,
  sizes,
  catalogueOnly = false,
  ...imageProps
}: ProductImageProps) {
  const items = (Array.isArray(media) ? media : media ? [media] : []);
  const preferred = items.find((item) => item.purpose === (catalogueOnly ? "catalog" : preferredPurpose)) ?? items[0];
  const catalog = items.find((item) => item.purpose === "catalog");
  const detail = items.find((item) => item.purpose === "detail");
  const responsive = !catalogueOnly && hasDimensions(catalog) && hasDimensions(detail) && catalog.width !== detail.width;
  const sourceSet = responsive
    ? `${catalog.url} ${catalog.width}w, ${detail.url} ${detail.width}w`
    : undefined;
  const crop = catalogueOnly ? readCatalogueCrop(preferred?.catalogueCrop) : null;
  if (!preferred && !fallbackSrc) {
    return (
      <ProductImagePlaceholder
        className={typeof imageProps.className === "string" ? imageProps.className : undefined}
      />
    );
  }

  const image = (
    <FallbackImage
      {...imageProps}
      style={crop ? { ...imageProps.style, ...catalogueCropStyle(crop) } : imageProps.style}
      fallbackSrc={fallbackSrc}
      src={preferred?.url ?? fallbackSrc ?? "/images/hero/leaf-1.svg"}
      alt={preferred?.altText || alt}
      width={hasDimensions(preferred) ? preferred.width : undefined}
      height={hasDimensions(preferred) ? preferred.height : undefined}
      sizes={responsive ? sizes : undefined}
      data-orientation={orientationOf(preferred)}
      decoding={imageProps.decoding ?? "async"}
    />
  );

  if (!responsive) return image;
  return (
    <picture>
      <source srcSet={sourceSet} sizes={sizes} />
      {image}
    </picture>
  );
}
