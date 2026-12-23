-- Additive outdoor plant unit surcharge: unitPriceQar stores the effective unit price,
-- priceSurchargeQar stores the additional surcharge per unit, and base price is recoverable
-- as (unitPriceQar - priceSurchargeQar). Existing order items default to 0.
ALTER TABLE public."OrderItem"
  ADD COLUMN "priceSurchargeQar" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "OrderItem_priceSurchargeQar_check" CHECK ("priceSurchargeQar" >= 0);
