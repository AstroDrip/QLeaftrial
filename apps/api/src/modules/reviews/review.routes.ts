import { Router } from "express";
import { applyEdgeOnlyCacheHeaders } from "../../middleware/cache-headers.js";
import { ApiError } from "../../middleware/error-handler.js";
import { consumeRateLimit } from "../../lib/rate-limit.js";
import { requireAdmin } from "../auth/auth.middleware.js";
import { updateReviewSchema, createManualReviewSchema, moveReviewSchema, inspectReviewInvitationSchema, submitGuestReviewSchema } from "./review.schemas.js";
import { actorFrom } from "../admin/audit.js";
import { inspectReviewInvitation, listProductReviews, submitGuestReview } from "./review-invitations.service.js";
import {
  deleteReview,
  createManualReview,
  listAdminReviews,
  listPublishedReviews,
  moveManualReview,
  updateReview,
} from "./review.service.js";

export const reviewRouter = Router();

async function enforceReviewRateLimit(request: { ip?: string; socket: { remoteAddress?: string } }, response: { setHeader(name: string, value: string): void }, limiter: string, limit: number) {
  const clientKey = request.ip || request.socket.remoteAddress || "unknown";
  const decision = await consumeRateLimit({ limiter, clientKey, limit, windowMs: 15 * 60_000 });
  if (decision.limited) {
    response.setHeader("Retry-After", String(decision.retryAfterSeconds));
    throw new ApiError(429, "RATE_LIMITED", "Too many review attempts. Please try again later.");
  }
}

reviewRouter.get("/reviews", async (_request, response) => {
  applyEdgeOnlyCacheHeaders(response);
  response.json({ items: await listPublishedReviews() });
});

reviewRouter.get("/products/:productId/reviews", async (request, response) => {
  applyEdgeOnlyCacheHeaders(response);
  response.json(await listProductReviews(request.params.productId));
});
reviewRouter.post("/review-invitations/inspect", async (request, response) => {
  const parsed = inspectReviewInvitationSchema.safeParse(request.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid review invitation");
  await enforceReviewRateLimit(request, response, "review-invitation-inspect", 30);
  response.setHeader("Cache-Control", "no-store");
  response.json(await inspectReviewInvitation(parsed.data.token));
});
reviewRouter.post("/review-invitations/submit", async (request, response) => {
  const parsed = submitGuestReviewSchema.safeParse(request.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid review submission");
  await enforceReviewRateLimit(request, response, "review-invitation-submit", 5);
  response.setHeader("Cache-Control", "no-store");
  response.status(201).json(await submitGuestReview(parsed.data));
});

reviewRouter.use("/admin/reviews", requireAdmin);

function invalid(message: string | undefined, fallback: string): ApiError {
  return new ApiError(400, "VALIDATION_ERROR", message ?? fallback);
}

reviewRouter.get("/admin/reviews", async (_request, response) => {
  response.setHeader("Cache-Control", "no-store");
  response.json({ items: await listAdminReviews() });
});

reviewRouter.post("/admin/reviews", async (request, response) => {
  const parsed = createManualReviewSchema.safeParse(request.body);
  if (!parsed.success) throw invalid(parsed.error.issues[0]?.message, "Invalid Customer Story");
  response.setHeader("Cache-Control", "no-store");
  response.status(201).json(await createManualReview(parsed.data, actorFrom(response.locals)));
});

reviewRouter.patch("/admin/reviews/:id", async (request, response) => {
  const parsed = updateReviewSchema.safeParse(request.body);
  if (!parsed.success) throw invalid(parsed.error.issues[0]?.message, "Invalid review changes");
  response.setHeader("Cache-Control", "no-store");
  response.json(await updateReview(request.params.id, parsed.data, actorFrom(response.locals)));
});

reviewRouter.post("/admin/reviews/:id/move", async (request, response) => {
  const parsed = moveReviewSchema.safeParse(request.body);
  if (!parsed.success) throw invalid(parsed.error.issues[0]?.message, "Invalid move direction");
  await moveManualReview(request.params.id, parsed.data.direction);
  response.status(204).end();
});

reviewRouter.delete("/admin/reviews/:id", async (request, response) => {
  await deleteReview(request.params.id);
  response.status(204).end();
});
