-- Forward-only removal of the obsolete warehouse inventory model.
-- Historical prices, order snapshots, payment fields and audit records are preserved.

ALTER TABLE "OrderItem" DROP COLUMN "reservedQuantity";
ALTER TABLE "OrderItem" DROP COLUMN "fulfilledQuantity";

UPDATE "Order"
SET "status" = 'CONFIRMED'
WHERE "status" IN ('PREPARING', 'OUT_FOR_DELIVERY');

DROP TABLE "InventoryMovement";
DROP TABLE "Inventory";
