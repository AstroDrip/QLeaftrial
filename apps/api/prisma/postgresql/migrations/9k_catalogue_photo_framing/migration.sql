-- Null leaves every existing photograph uncropped. No media or product rows are rewritten.
ALTER TABLE "public"."ProductMedia" ADD COLUMN "catalogueCrop" TEXT;
