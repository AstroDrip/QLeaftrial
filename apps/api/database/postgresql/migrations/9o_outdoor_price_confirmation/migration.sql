-- Additive only: existing orders keep their prices and are not marked for confirmation.
ALTER TABLE public."Order" ADD COLUMN "priceConfirmationPending" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public."OrderItem" ADD COLUMN "priceToConfirm" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "priceConfirmedAt" TIMESTAMP(3),
ADD COLUMN "priceConfirmedBy" TEXT;
