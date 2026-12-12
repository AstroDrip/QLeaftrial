import { z } from "zod";
import { SHOP_SPACES } from "../../lib/shop-spaces.js";

const optionalFilter = z.preprocess(
  (value) => typeof value === "string" && value.trim() === "" ? undefined : value,
  z.string().trim().min(1).max(100).optional(),
);

export const productQuerySchema = z.object({
  space: z.enum(SHOP_SPACES.map(space => space.key)).optional(),
  q: optionalFilter,
  category: optionalFilter,
  light: z.preprocess(value => typeof value === "string" && !value.trim() ? undefined : value, z.string().trim().min(1).max(500).optional()),
  placement: z.enum(["indoor", "outdoor"]).optional().catch(undefined),
  size: z.enum(["small", "medium", "large"]).optional().catch(undefined),
  lang: z.enum(["en", "ar"]).default("en"),
  minPrice: z.coerce.number().int().nonnegative().optional(),
  maxPrice: z.coerce.number().int().nonnegative().optional(),
  featured: z.enum(["1"]).optional(),
  page: z.coerce.number().int().positive().default(1),
  // Homepage uses the same owner ordering without All Plants category mixing.
  scope: z.enum(["home"]).optional(),
  // No sort given: best match first when searching, otherwise owner order.
  sort: z.enum(["owner", "relevance", "name-asc", "price-asc", "price-desc", "newest", "featured"]).optional(),
});

export type ProductQuery = z.infer<typeof productQuerySchema>;

export type ProductMedia = {
  catalogueCrop?: string | null;
  url: string;
  altText: string;
  width: number | null;
  height: number | null;
  purpose: string | null;
};

export type ProductSummary = {
  description: string;
  descriptionAr: string | null;
  categoryParent?: string | null;
  categoryPriority?: boolean;
  categorySortOrder?: number;
  spaces?: string[];
  id: string;
  slug: string;
  name: string;
  nameAr: string | null;
  category: string;
  categoryAr: string | null;
  light: string | null;
  lightAr: string | null;
  priceQar: number;
  // The genuine earlier price, present only when it is higher than priceQar.
  compareAtPriceQar: number | null;
  featured: boolean;
  scientificName: string | null;
  careLevel: string | null;
  heightCm: number | null;
  sizeNote: string | null;
  sizeNoteAr: string | null;
  potIncluded: boolean | null;
  handlingNote: string | null;
  handlingNoteAr: string | null;
  placement: string | null;
  createdAt: string;
  image: ProductMedia | null;
  media: ProductMedia[];
};

export type ProductDetail = ProductSummary & {
  description: string;
  descriptionAr: string | null;
  watering: string | null;
  wateringAr: string | null;
  humidity: string | null;
  humidityAr: string | null;
  soil: string | null;
  soilAr: string | null;
  temperature: string | null;
  temperatureAr: string | null;
};
