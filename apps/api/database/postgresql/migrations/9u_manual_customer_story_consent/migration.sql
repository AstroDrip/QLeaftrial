-- Manual Customer Stories require recorded customer permission before publication.
-- Existing review/order invitation records are preserved; no historical consent is inferred.
ALTER TABLE public."Review"
  ADD COLUMN "publicationConsentAt" TIMESTAMP(3),
  ADD COLUMN "publicationConsentBy" TEXT;
