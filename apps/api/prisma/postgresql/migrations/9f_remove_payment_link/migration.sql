-- Remove the obsolete PAYMENT_LINK payment method from the active PaymentMethod enum.
-- This migration must never silently convert or delete an unexpected PAYMENT_LINK order.
--
-- Strategy (PostgreSQL cannot drop a single enum value with ALTER TYPE ... DROP VALUE):
--   1. Abort if any Order row still uses PAYMENT_LINK.
--   2. Create a replacement enum containing only COD and FAWRAN.
--   3. Convert Order.paymentMethod to the replacement enum.
--   4. Drop the old enum and rename the replacement to PaymentMethod.
--   5. Drop the legacy paymentUrl column (exclusively Payment Link-related; no active consumers).

-- 1. Guard: refuse to proceed if PAYMENT_LINK orders exist.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "public"."Order"
    WHERE "paymentMethod"::text = 'PAYMENT_LINK'
  ) THEN
    RAISE EXCEPTION
      'Cannot remove PAYMENT_LINK from PaymentMethod: existing orders were found';
  END IF;
END
$$;

-- 2. Create the replacement enum with only the supported payment methods.
CREATE TYPE "public"."PaymentMethod_new" AS ENUM ('COD', 'FAWRAN');

-- 3. Convert the Order.paymentMethod column to the replacement enum.
ALTER TABLE "public"."Order"
ALTER COLUMN "paymentMethod"
TYPE "public"."PaymentMethod_new"
USING ("paymentMethod"::text::"public"."PaymentMethod_new");

-- 4. Drop the old enum and rename the replacement to PaymentMethod.
DROP TYPE "public"."PaymentMethod";

ALTER TYPE "public"."PaymentMethod_new"
RENAME TO "PaymentMethod";

-- 5. Remove the legacy paymentUrl column (no remaining consumers).
ALTER TABLE "public"."Order"
DROP COLUMN "paymentUrl";
