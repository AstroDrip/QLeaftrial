-- Forward-only removal of the obsolete warehouse inventory model.
-- Keep this migration atomic: a failed enum conversion must not leave the
-- production schema partially transformed.
BEGIN;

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

-- The column default is bound to the old enum type. Remove it before changing
-- the column type, then restore the equivalent default after renaming the type.
ALTER TABLE "public"."Order"
ALTER COLUMN "status" DROP DEFAULT;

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

ALTER TABLE "public"."Order"
ALTER COLUMN "status" SET DEFAULT 'PENDING'::"public"."OrderStatus";

ALTER TABLE "public"."OrderItem"
DROP COLUMN "fulfilledQuantity";

ALTER TABLE "public"."OrderItem"
DROP COLUMN "reservedQuantity";

DROP TABLE "public"."InventoryMovement";
DROP TABLE "public"."Inventory";

COMMIT;
