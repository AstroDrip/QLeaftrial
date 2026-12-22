-- Tie new guest reviews to the exact purchased order line. Existing historical reviews remain valid
-- with a NULL orderItemId and are not deleted or rewritten.
ALTER TABLE public."OrderItem"
  ADD CONSTRAINT "OrderItem_id_productId_key" UNIQUE ("id", "productId");

ALTER TABLE public."Review"
  ADD COLUMN "orderItemId" TEXT;

-- The composite reference prevents a review from being attached to an order item for another product.
-- If an eligible order line is later removed, keep the review and clear only its verification link.
ALTER TABLE public."Review"
  ADD CONSTRAINT "Review_orderItemId_productId_fkey"
  FOREIGN KEY ("orderItemId", "productId")
  REFERENCES public."OrderItem" ("id", "productId")
  ON DELETE SET NULL ("orderItemId")
  ON UPDATE RESTRICT;

CREATE UNIQUE INDEX "Review_orderItemId_key"
  ON public."Review" ("orderItemId");

CREATE TABLE public."ReviewInvitation" (
  "id" TEXT NOT NULL,
  "orderItemId" TEXT NOT NULL,
  "tokenHash" VARCHAR(64) NOT NULL,
  "tokenCipher" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "sentAt" TIMESTAMP(3),
  "submittedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ReviewInvitation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReviewInvitation_tokenHash_check" CHECK ("tokenHash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "ReviewInvitation_orderItemId_fkey"
    FOREIGN KEY ("orderItemId") REFERENCES public."OrderItem" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ReviewInvitation_orderItemId_key"
  ON public."ReviewInvitation" ("orderItemId");
CREATE UNIQUE INDEX "ReviewInvitation_tokenHash_key"
  ON public."ReviewInvitation" ("tokenHash");
CREATE INDEX "ReviewInvitation_expiresAt_idx"
  ON public."ReviewInvitation" ("expiresAt");
