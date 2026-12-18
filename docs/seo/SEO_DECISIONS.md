# QLeaves SEO decisions

Updated: 2026-12-18

## Implementation choices

- Server-render initial metadata for the homepage, About, Services, Privacy, Terms, Shipping & Returns, Blog index, shop, products and published articles. Static English/Arabic copy lives in `apps/api/src/lib/public-page-seo.ts` and is shared by the web pages.
- Keep Organization and WebSite JSON-LD present in the initial shell and after React hydration. Route graphs are merged by stable `@id` values.
- Render Product, BreadcrumbList, BlogPosting and Service schemas from existing public records. Product reviews come from `public-review.service.ts`, which is also used by the existing public reviews endpoint. Unpublished reviews are excluded. A product Offer is emitted only when ordering is enabled and the stored price is greater than zero; no availability or stock is inferred.
- A category is indexable only when it and its ancestors are active, it has collection copy and at least one published product. Empty, inactive, filtered, invalid and out-of-range shop pages are noindexed. Public product filters and category navigation omit inactive category placements when live filter data is available.
- English and Arabic static pages use the existing `?lang=ar` URL convention. Product alternate URLs are emitted only when the product has both Arabic name and description. No Arabic translation relationship is assumed for individual blog posts.
- Keep existing product slugs and destination URLs. The published `test-test` article is not deleted or redirected: direct access remains, while metadata is noindex and the post is omitted from public blog lists and sitemap.
- Keep the existing wildcard `www` redirect and add an explicit www homepage redirect. Vercel sends route requests to the existing server metadata handler; no deployment, database, or migration changes are included.

## Search Console evidence and limits

The supplied combined coverage export contained 18 “Crawled – currently not indexed” examples, 50 “Discovered – currently not indexed” examples, one www “Page with redirect” example, and two “Alternative page with proper canonical tag” examples. The discovered URL set contained product URL variants and Arabic/legal URLs; the crawled set included product URLs and `/blog/test-test`. Export rows are examples, not a complete inventory or proof of Google’s current index state. The website’s Search Console property, submitted sitemap status and URL Inspection results were not available to this code task, so no indexing outcome is claimed.

## Files and verification

Source behavior is implemented in the API SEO metadata and sitemap modules, public product/review data access, `vercel.json`, and the matching web metadata/category/blog components. Focused regression coverage is in `apps/api/tests/sitemap.test.ts` and `apps/web/src/components/Seo.test.tsx`.

From the repository root, run:

```powershell
npm run test -w @qleaves/api -- tests/sitemap.test.ts
npm run test -w @qleaves/web -- src/components/Seo.test.tsx src/features/catalog/CatalogPage.test.tsx src/features/blog/BlogPages.test.tsx
npm run typecheck -w @qleaves/api
npm run typecheck -w @qleaves/web
git diff --check
```

The API tests use the repository’s disposable test database guard. Do not point test commands at production. Search Console reprocessing and any production deployment remain separate operational steps.
