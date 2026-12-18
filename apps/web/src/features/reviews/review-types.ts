// Customer Stories and product reviews share the same public moderation record.
export type StoryReview = {
  customerName: string;
  body: string;
  rating: number;
  imageUrl: string | null;
  product: { slug: string; name: string; nameAr?: string | null } | null;
  reviewedAt: string | null;
  location: string | null;
  label: string | null;
};

export type PublicReview = StoryReview & { id: string };

export type ProductReview = {
  id: string;
  customerName: string;
  body: string;
  rating: number;
  imageUrl: string | null;
  reviewedAt: string;
  verifiedPurchase: boolean;
};

export type ProductReviewSummary = {
  averageRating: number;
  reviewCount: number;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
};

export type ProductReviewsResponse = {
  summary: ProductReviewSummary;
  items: ProductReview[];
};

export type ReviewInvitation = {
  product: {
    slug: string;
    name: string;
    nameAr: string | null;
    imageUrl: string | null;
  };
  customerName: string;
  expiresAt: string;
};

export type GuestReviewSubmission = {
  id: string;
  productSlug: string;
  productName: string;
  submitted: true;
};
