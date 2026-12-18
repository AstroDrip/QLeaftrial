import { errorFromResponse } from "../../lib/api-error";
import type {
  GuestReviewSubmission,
  ProductReviewsResponse,
  PublicReview,
  ReviewInvitation,
} from "./review-types";

const API = "/api/v1";

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw await errorFromResponse(response);
  return await response.json() as T;
}

export const reviewApi = {
  list: async (): Promise<PublicReview[]> => {
    const response = await fetch(`${API}/reviews`);
    if (!response.ok) throw await errorFromResponse(response);
    return ((await response.json()) as { items: PublicReview[] }).items;
  },
  product: async (productId: string, signal?: AbortSignal): Promise<ProductReviewsResponse> => {
    const response = await fetch(`${API}/products/${encodeURIComponent(productId)}/reviews`, { signal });
    if (!response.ok) throw await errorFromResponse(response);
    return await response.json() as ProductReviewsResponse;
  },
  inspectInvitation: (token: string) => postJson<ReviewInvitation>("/review-invitations/inspect", { token }),
  submitInvitation: (input: { token: string; rating: number; body: string; imageDataUrl?: string }) =>
    postJson<GuestReviewSubmission>("/review-invitations/submit", input),
};
