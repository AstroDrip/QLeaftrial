ALTER TABLE "Order" ADD COLUMN "transactionReference" TEXT;
ALTER TABLE "Order" ADD COLUMN "paymentVerifiedAt" DATETIME;
ALTER TABLE "Order" ADD COLUMN "paymentVerifiedBy" TEXT;
ALTER TABLE "Order" ADD COLUMN "refundRequiredAt" DATETIME;
