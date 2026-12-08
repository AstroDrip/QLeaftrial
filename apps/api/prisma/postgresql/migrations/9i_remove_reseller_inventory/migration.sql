-- Forward-only removal of the obsolete warehouse inventory model.

-- PostgreSQL cannot drop enum values directly. Replace the enum after guarding
-- against any status outside the historical enum values.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "public"."Order"
    WHERE "status"::text NOT IN (
      'PENDING',
      'CONFIRMED',
      'PREPARING',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
      'CANCELLED'
    )
  ) THEN
    RAISE EXCEPTION 'Unexpected OrderStatus value found';
  END IF;
END
$$;

UPDATE "public"."Order"
SET "status" = 'CONFIRMED'
WHERE "status"::text IN ('PREPARING', 'OUT_FOR_DELIVERY');

CREATE TYPE "public"."OrderStatus_new" AS ENUM (
  'PENDING',
  'CONFIRMED',
  'DELIVERED',
  'CANCELLED'
);

ALTER TABLE "public"."Order"
ALTER COLUMN "status"
TYPE "public"."OrderStatus_new"
USING (
  CASE "status"::text
    WHEN 'PREPARING' THEN 'CONFIRMED'
    WHEN 'OUT_FOR_DELIVERY' THEN 'CONFIRMED'
    ELSE "status"::text
  END
)::"public"."OrderStatus_new";

DROP TYPE "public"."OrderStatus";

ALTER TYPE "public"."OrderStatus_new"
RENAME TO "OrderStatus";

ALTER TABLE "public"."OrderItem"
DROP COLUMN "reservedQuantity";

ALTER TABLE "public"."OrderItem"
DROP COLUMN "fulfilledQuantity";

DROP TABLE "public"."InventoryMovement";
DROP TABLE "public"."Inventory";
