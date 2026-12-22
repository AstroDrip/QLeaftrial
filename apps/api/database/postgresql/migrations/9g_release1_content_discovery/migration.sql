CREATE TABLE "ProductSpace" (
  "productId" TEXT NOT NULL,
  "space" TEXT NOT NULL,
  PRIMARY KEY ("productId", "space"),
  CONSTRAINT "ProductSpace_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ProductSpace_space_idx" ON "ProductSpace"("space");
CREATE TABLE "BlogArticle" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "slug" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "excerpt" TEXT NOT NULL,
  "author" TEXT NOT NULL,
  "topic" TEXT NOT NULL,
  "language" TEXT NOT NULL DEFAULT 'en',
  "content" TEXT NOT NULL,
  "coverId" TEXT,
  "published" BOOLEAN NOT NULL DEFAULT false,
  "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "BlogArticle_slug_key" ON "BlogArticle"("slug");
CREATE INDEX "BlogArticle_published_publishedAt_idx" ON "BlogArticle"("published", "publishedAt");
CREATE TABLE "BlogImage" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "articleId" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "alt" TEXT NOT NULL,
  CONSTRAINT "BlogImage_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "BlogArticle" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "BlogImage_articleId_idx" ON "BlogImage"("articleId");
