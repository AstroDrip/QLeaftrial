-- Null leaves every existing photograph uncropped. No media or product rows are rewritten.
ALTER TABLE "ProductMedia" ADD COLUMN "catalogueCrop" TEXT;
