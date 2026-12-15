-- Owner-approved product-model cleanup. Back up the original values and space
-- assignments before applying this irreversible migration to any real database.
ALTER TABLE "Product"
  DROP COLUMN "costPrice",
  DROP COLUMN "compareAtPriceQar",
  DROP COLUMN "potIncluded",
  DROP COLUMN "placement";

DROP TABLE "ProductSpace";
