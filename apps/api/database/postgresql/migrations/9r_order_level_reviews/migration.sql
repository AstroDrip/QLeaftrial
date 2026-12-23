-- Order-level customer reviews: one Review per order, associated with all distinct purchased products
-- via ReviewProduct, and invited through OrderReviewInvitation. Historical reviews keep orderId NULL.

ALTER TABLE public."Review"
  ADD COLUMN "orderId" TEXT;

ALTER TABLE public."Review"
  ADD CONSTRAINT "Review_orderId_fkey"
  FOREIGN KEY ("orderId")
  REFERENCES public."Order" ("id")
  ON DELETE SET NULL
  ON UPDATE RESTRICT;

CREATE UNIQUE INDEX "Review_orderId_key"
  ON public."Review" ("orderId")
  WHERE "orderId" IS NOT NULL;

CREATE TABLE public."ReviewProduct" (
  "reviewId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReviewProduct_pkey" PRIMARY KEY ("reviewId", "productId"),
  CONSTRAINT "ReviewProduct_reviewId_fkey"
    FOREIGN KEY ("reviewId") REFERENCES public."Review" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReviewProduct_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES public."Product" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "ReviewProduct_productId_idx"
  ON public."ReviewProduct" ("productId");

CREATE TABLE public."OrderReviewInvitation" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "tokenHash" VARCHAR(64) NOT NULL,
  "tokenCipher" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "sentAt" TIMESTAMP(3),
  "submittedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OrderReviewInvitation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OrderReviewInvitation_tokenHash_check" CHECK ("tokenHash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "OrderReviewInvitation_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES public."Order" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "OrderReviewInvitation_active_orderId_key"
  ON public."OrderReviewInvitation" ("orderId")
  WHERE "revokedAt" IS NULL;

CREATE UNIQUE INDEX "OrderReviewInvitation_tokenHash_key"
  ON public."OrderReviewInvitation" ("tokenHash");

CREATE INDEX "OrderReviewInvitation_expiresAt_idx"
  ON public."OrderReviewInvitation" ("expiresAt");

-- Keep guest-review invitation secrets private from Supabase Data API roles.
ALTER TABLE public."OrderReviewInvitation"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."OrderReviewInvitation"
  NO FORCE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES
  ON TABLE public."OrderReviewInvitation"
  FROM PUBLIC, anon, authenticated;

-- Retire unsent legacy per-item review jobs so they cannot send dead per-item links.
UPDATE public."NotificationOutbox"
  SET "status" = 'DISABLED',
      "leaseExpiresAt" = NULL,
      "updatedAt" = CURRENT_TIMESTAMP
  WHERE "eventType" = 'REVIEW_INVITE'
    AND "status" IN ('PENDING', 'SENDING')
    AND ("dedupeKey" LIKE 'review-invitation:%' OR "dedupeKey" LIKE 'review-batch:%');
