export type StoryProduct = { slug: string; name: string; nameAr?: string | null };

// Customer Stories and product reviews share the same public moderation record.
export type StoryReview = {
  customerName: string;
  body: string;
  rating: number;
  imageUrl: string | null;
  product: StoryProduct | null;
  products?: StoryProduct[];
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

export type ReviewInvitationProduct = {
  slug: string;
  name: string;
  nameAr: string | null;
  imageUrl: string | null;
  quantity: number;
};

export type ReviewInvitation = {
  products: ReviewInvitationProduct[];
  customerName: string;
  expiresAt: string;
};

export type GuestReviewSubmission = {
  id: string;
  submitted: true;
};
