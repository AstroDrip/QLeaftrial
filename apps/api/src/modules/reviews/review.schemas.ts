import { z } from "zod";

const imageDataUrl = z.string()
  .regex(/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/, "Image must be a base64 encoded PNG, JPEG, WebP, or GIF")
  .max(3_000_000, "Image must be smaller than 2 MB");

const optionalLine = (maximum: number) => z.string().trim().max(maximum).nullable().optional();

// A calendar day (YYYY-MM-DD) that is not in the future; the review date is shown, never used for ordering.
const reviewDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-10-31").refine((value) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value) && parsed.getTime() <= Date.now() + 86_400_000;
}, "Use a real date that is not in the future");

const reviewFields = {
  customerName: z.string().trim().min(2, "Enter the customer name").max(80),
  body: z.string().trim().min(10, "The review needs at least 10 characters").max(600, "Keep the review under 600 characters"),
  rating: z.number().int().min(1).max(5),
  productId: z.string().trim().min(1).max(60).nullable().optional(),
  reviewedAt: reviewDate.nullable().optional(),
  location: optionalLine(60),
  label: optionalLine(48),
  published: z.boolean().optional(),
};


export const updateReviewSchema = z
  .object({
    customerName: reviewFields.customerName.optional(),
    body: reviewFields.body.optional(),
    rating: reviewFields.rating.optional(),
    productId: reviewFields.productId,
    reviewedAt: reviewFields.reviewedAt,
    location: reviewFields.location,
    label: reviewFields.label,
    published: reviewFields.published,
    imageDataUrl: imageDataUrl.optional(),
    removeImage: z.boolean().optional(),
    permissionConfirmed: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((field) => field !== undefined), "At least one review field is required")
  .refine((value) => !(value.imageDataUrl && value.removeImage), "Choose either a new image or removing the image");

export type UpdateReviewInput = z.infer<typeof updateReviewSchema>;

export const createManualReviewSchema = z.object({
  customerName: reviewFields.customerName,
  body: reviewFields.body,
  rating: reviewFields.rating,
  productId: reviewFields.productId,
  reviewedAt: reviewFields.reviewedAt,
  location: reviewFields.location,
  label: reviewFields.label,
  published: reviewFields.published.default(false),
  permissionConfirmed: z.boolean(),
  imageDataUrl: imageDataUrl.optional(),
}).strict().refine(value => !value.published || value.permissionConfirmed, "Customer permission is required before publishing");
export type CreateManualReviewInput = z.infer<typeof createManualReviewSchema>;

export const moveReviewSchema = z.object({ direction: z.enum(["up", "down"]) }).strict();

// Guest submissions are authorized by an unguessable purchase token, never by a caller-supplied product/order ID.
const invitationToken = z.string().min(40).max(80).regex(/^[A-Za-z0-9_-]+$/);
export const inspectReviewInvitationSchema = z.object({ token: invitationToken }).strict();
export const submitGuestReviewSchema = z.object({
  token: invitationToken,
  rating: z.number().int().min(1).max(5),
  body: z.string().trim().min(10).max(600),
  imageDataUrl: imageDataUrl.optional(),
}).strict();
export type SubmitGuestReviewInput = z.infer<typeof submitGuestReviewSchema>;

export type PublicReviewProduct = { slug: string; name: string; nameAr: string | null };

export type PublicReview = {
  id: string;
  customerName: string;
  body: string;
  rating: number;
  imageUrl: string | null;
  product: PublicReviewProduct | null;
  products: PublicReviewProduct[];
  reviewedAt: string | null;
  location: string | null;
  label: string | null;
};

export type AdminReviewProduct = { id: string; slug: string; name: string; nameAr: string | null };

export type AdminReview = {
  id: string;
  customerName: string;
  body: string;
  rating: number;
  imageUrl: string | null;
  productId: string | null;
  orderItemId: string | null;
  orderId: string | null;
  verifiedPurchase: boolean;
  productName: string | null;
  products: AdminReviewProduct[];
  reviewedAt: string | null;
  location: string | null;
  label: string | null;
  sortOrder: number;
  published: boolean;
  createdAt: string;
  publicationConsentAt: string | null;
  publicationConsentBy: string | null;
};
