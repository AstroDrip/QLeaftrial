ALTER TABLE "public"."OrderItem" ADD COLUMN "reservedQuantity" INTEGER NOT NULL DEFAULT 0 CHECK ("reservedQuantity" >= 0 AND "reservedQuantity" <= "quantity");
ALTER TABLE "public"."OrderItem" ADD COLUMN "fulfilledQuantity" INTEGER NOT NULL DEFAULT 0 CHECK ("fulfilledQuantity" >= 0 AND "fulfilledQuantity" + "reservedQuantity" <= "quantity");

-- Existing open orders already deducted these units. Backfill the reservation without deducting again.
UPDATE "public"."OrderItem" SET "reservedQuantity" = "quantity"
WHERE "orderId" IN (SELECT "id" FROM "public"."Order" WHERE "status" IN ('PENDING', 'CONFIRMED', 'PREPARING', 'OUT_FOR_DELIVERY'));
UPDATE "public"."OrderItem" SET "fulfilledQuantity" = "quantity"
WHERE "orderId" IN (SELECT "id" FROM "public"."Order" WHERE "status" = 'DELIVERED');

CREATE TABLE "public"."InventoryMovement" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "productId" TEXT NOT NULL,
  "orderId" TEXT,
  "kind" TEXT NOT NULL,
  "before" INTEGER NOT NULL,
  "after" INTEGER NOT NULL,
  "quantity" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "adminUserId" TEXT,
  "adminName" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "InventoryMovement_productId_createdAt_idx" ON "public"."InventoryMovement"("productId", "createdAt");
CREATE INDEX "InventoryMovement_orderId_idx" ON "public"."InventoryMovement"("orderId");
