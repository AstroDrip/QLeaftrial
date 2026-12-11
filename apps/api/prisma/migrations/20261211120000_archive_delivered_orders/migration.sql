-- Archive visibility only. Existing orders are not modified.
ALTER TABLE "Order" ADD COLUMN "archivedAt" DATETIME;
CREATE INDEX "Order_status_archivedAt_createdAt_idx" ON "Order"("status", "archivedAt", "createdAt");
