/**
 * Public catalogue snapshot types. These mirror the public product shape the
 * backend publishes (supplier cost and admin-only fields are excluded).
 */
export interface CatalogueMedia {
  url: string;
  altText: string;
  width: number | null;
  height: number | null;
  purpose: string | null;
  sortOrder: number;
  photoKey?: string | null;
  catalogueCrop?: string | null;
}

export interface CatalogueProduct {
  categoryParent?: string | null;
  categoryPriority?: boolean;
  categorySortOrder?: number;
  spaces?: string[];
  id: string;
  slug: string;
  name: string;
  nameAr: string | null;
  description: string;
  descriptionAr: string | null;
  category: string;
  categoryAr: string | null;
  light: string | null;
  lightAr: string | null;
  priceQar: number;
  /** ISO date; used to order "newest" the same way the API does. Absent in older snapshots. */
  createdAt?: string;
  compareAtPriceQar?: number | null;
  featured?: boolean;
  scientificName?: string | null;
  searchAliases?: string | null;
  careLevel?: string | null;
  watering?: string | null;
  wateringAr?: string | null;
  humidity?: string | null;
  humidityAr?: string | null;
  soil?: string | null;
  soilAr?: string | null;
  temperature?: string | null;
  temperatureAr?: string | null;
  heightCm?: number | null;
  sizeNote?: string | null;
  sizeNoteAr?: string | null;
  potIncluded?: boolean | null;
  handlingNote?: string | null;
  handlingNoteAr?: string | null;
  placement?: string | null;
  image: CatalogueMedia | null;
  media: CatalogueMedia[];
}

export interface CatalogueSnapshot {
  version: string;
  generatedAt: string;
  productCount: number;
  categoryOrder?: string[];
  products: CatalogueProduct[];
}
