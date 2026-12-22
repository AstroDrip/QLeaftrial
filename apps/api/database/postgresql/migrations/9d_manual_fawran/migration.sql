ALTER TYPE "public"."PaymentMethod" ADD VALUE 'FAWRAN';
ALTER TABLE "public"."Order"
  ADD COLUMN "transactionReference" TEXT,
  ADD COLUMN "paymentVerifiedAt" TIMESTAMP(3),
  ADD COLUMN "paymentVerifiedBy" TEXT,
  ADD COLUMN "refundRequiredAt" TIMESTAMP(3);
