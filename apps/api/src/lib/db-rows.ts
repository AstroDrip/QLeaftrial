// Explicit PostgreSQL row contracts. Historical schema is the reference, not a runtime dependency.
export type PaymentMethod = "COD" | "FAWRAN";
export type PaymentStatus = "PENDING" | "PAID" | "FAILED";
export type OrderStatus = "PENDING" | "CONFIRMED" | "DELIVERED" | "CANCELLED";
export interface AdminUserRow {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  createdAt: Date;
  updatedAt: Date;
}
export interface StoreSettingsRow {
  id: string;
  orderingEnabled: boolean;
  commercialRegistration: string | null;
  ecommerceLicense: string | null;
  businessAddress: string | null;
  supportEmail: string | null;
  supportPhone: string | null;
  deliveryFeeQar: number | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface SessionRow {
  id: string;
  tokenHash: string;
  adminUserId: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}
export interface ProductRow {
  id: string;
  slug: string;
  sku: string;
  name: string;
  nameAr: string | null;
  description: string;
  descriptionAr: string | null;
  category: string;
  categoryAr: string | null;
  light: string | null;
  lightAr: string | null;
  priceQar: number;
  published: boolean;
  featured: boolean;
  scientificName: string | null;
  watering: string | null;
  wateringAr: string | null;
  humidity: string | null;
  humidityAr: string | null;
  soil: string | null;
  soilAr: string | null;
  temperature: string | null;
  temperatureAr: string | null;
  careLevel: string | null;
  heightCm: number | null;
  sizeNote: string | null;
  sizeNoteAr: string | null;
  handlingNote: string | null;
  handlingNoteAr: string | null;
  needsReview: boolean;
  reviewNote: string | null;
  searchAliases: string | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface CategoryRow {
  id: string;
  slug: string;
  name: string;
  nameAr: string | null;
  parentId: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}
export interface ProductCategoryRow {
  productId: string;
  categoryId: string;
  ownerPriority: boolean;
  sortOrder: number;
  reviewRequired: boolean;
  reviewNote: string | null;
}
export interface BlogArticleRow {
  kind: "story" | "project";
  featured: boolean;
  project: string | null;
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  author: string;
  topic: string;
  language: string;
  content: string;
  coverId: string | null;
  published: boolean;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface BlogImageRow {
  id: string;
  articleId: string;
  source: string;
  mimeType: string;
  alt: string;
}
export interface ProductMediaRow {
  id: string;
  productId: string;
  url: string;
  altText: string;
  sortOrder: number;
  width: number | null;
  height: number | null;
  purpose: string | null;
  photoKey: string | null;
  contentHash: string | null;
  catalogueCrop: string | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface OrderRow {
  priceConfirmationPending: boolean;
  id: string;
  orderNumber: string;
  idempotencyKey: string | null;
  requestFingerprint: string | null;
  customerName: string;
  phone: string;
  email: string | null;
  addressLine1: string;
  area: string;
  deliveryNotes: string | null;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  transactionReference: string | null;
  paymentVerifiedAt: Date | null;
  paymentVerifiedBy: string | null;
  refundRequiredAt: Date | null;
  editSummary: string | null;
  status: OrderStatus;
  subtotalQar: number;
  deliveryFeeQar: number;
  deliveryChargePending: boolean;
  deliveryFeeConfirmedAt: Date | null;
  deliveryFeeConfirmedBy: string | null;
  sheetSyncedAt: Date | null;
  sheetSyncError: string | null;
  archivedAt: Date | null;
  deliveryLocationManual: boolean;
  createdAt: Date;
  updatedAt: Date;
}
export interface AdminAuditLogRow {
  id: string;
  adminUserId: string | null;
  adminName: string;
  action: string;
  orderId: string | null;
  orderNumber: string | null;
  detail: string;
  createdAt: Date;
}
export interface NotificationOutboxRow {
  id: string;
  dedupeKey: string;
  orderId: string;
  eventType: string;
  recipient: string;
  status: string;
  attempts: number;
  lastAttemptAt: Date | null;
  leaseExpiresAt: Date | null;
  nextAttemptAt: Date;
  lastErrorCode: string | null;
  providerMessageId: string | null;
  sentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface OrderDeliveryLocationRow {
  id: string;
  orderId: string;
  latitude: number;
  longitude: number;
  formattedAddress: string;
  countryCode: string;
  source: string;
  precision: string;
  accuracyMeters: number | null;
  area: string | null;
  zone: string | null;
  street: string | null;
  building: string | null;
  unit: string | null;
  landmark: string | null;
  provider: string | null;
  providerRef: string | null;
  confirmedAt: Date;
  createdAt: Date;
}
export interface OrderItemRow {
  priceToConfirm: boolean;
  priceSurchargeQar: number;
  priceConfirmedAt: Date | null;
  priceConfirmedBy: string | null;
  id: string;
  orderId: string;
  productId: string;
  productName: string;
  sku: string;
  unitPriceQar: number;
  quantity: number;
  createdAt: Date;
}
export interface ReviewRow {
  id: string;
  customerName: string;
  body: string;
  rating: number;
  imageUrl: string | null;
  productId: string | null;
  orderItemId: string | null;
  orderId: string | null;
  reviewedAt: Date | null;
  location: string | null;
  label: string | null;
  sortOrder: number;
  published: boolean;
  publicationConsentAt: Date | null;
  publicationConsentBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface ReviewProductRow {
  reviewId: string;
  productId: string;
  createdAt: Date;
}
export interface OrderReviewInvitationRow {
  id: string;
  orderId: string;
  tokenHash: string;
  tokenCipher: string;
  expiresAt: Date;
  sentAt: Date | null;
  submittedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface ReviewInvitationRow {
  id: string;
  orderItemId: string;
  tokenHash: string;
  tokenCipher: string;
  expiresAt: Date;
  sentAt: Date | null;
  submittedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface RateLimitBucketRow {
  limiter: string;
  keyHash: string;
  attempts: number;
  expiresAt: Date;
  updatedAt: Date;
}
