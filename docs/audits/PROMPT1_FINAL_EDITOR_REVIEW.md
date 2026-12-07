# Prompt 1 storefront and editor review — 2026-12-07

Scope confirmed by the owner: finish existing storefront, blog and admin flows; slightly expand confirmed office maintenance content; keep new production articles unpublished. Prompts 2 and 3 remain paused.

## Changes

- Blog editor: warn before abandoning unsaved edits through article switching, navigation or browser reload; preserve input after failed saves; show saved/draft status; add downward block movement and URL guidance. New articles still default to unpublished.
- Public journal and admin article list: retry failed requests. Article pages include a return link to the journal and explain unavailable content without exposing drafts.
- Editor layout: readable dark-theme buttons, visible focus, mobile wrapping and a correctly sized publication checkbox. Private previews continue to use authenticated image routes.
- Services: retain all four owner-confirmed tasks and add a short introduction and practical enquiry details in English and Arabic. No prices, new offerings, guarantees or visit frequencies were invented. Existing owner About copy is preserved.
- Storage: prefer a supplied legacy service-role JWT for Storage when both key types exist. Actual project checks rejected opaque-key-only requests with missing Authorization, and rejected the same opaque key as a bearer token with Invalid Compact JWS. Do not disable authorization or make the blog bucket public to bypass this.

## Verification

- Type checks and production build passed; existing MapLibre chunk-size warning remains.
- Editor tests: five passed, covering draft creation, private preview/publication, explicit discard, route/reload guards and save-failure recovery. React test runtime emits an act/suspense warning in the route test; its assertions pass and the actual browser flow is checked separately.
- Public blog tests: three passed, including safe text rendering, Arabic direction and request retry. Services/legal tests: seven passed.
- Blog API privacy tests: five passed, including anonymous management rejection, draft privacy, publish/unpublish, foreign-image rejection, slug conflicts and refusal to upload draft bytes to a public bucket. Storage tests: eight passed.
- Existing storefront/admin regression tests: 29 passed across category rail, catalogue, cart store and admin layout.
- Native Edge CDP with the isolated local fixture database: creation, save, private preview, unsaved-change protection, publication and unpublication passed. Twenty-four additional route/language/viewport combinations passed for Services, journal and populated admin editor at 320/390/768/1440 in English and Arabic. Disposable local articles are removed after each run. No Playwright or production article creation used.
- Final mobile screenshots exposed low-contrast editor buttons and oversized publication checkbox; corrected before release. Reports and images remain in ignored `test-results/prompt1-final/`.
- Live public `/api/v1/blog` and authenticated `/api/v1/admin/blog` both returned HTTP 200 with zero articles. Test session logged out. No production article content was invented or published.

## Production storage verified

The owner created both Supabase buckets and saved the service-role key. Verified configuration:

| Bucket | Visibility | Server variable |
| --- | --- | --- |
| product-images | Public | SUPABASE_PRODUCT_IMAGE_BUCKET=product-images |
| blog-images | Private | SUPABASE_BLOG_IMAGE_BUCKET=blog-images |

Both bucket variables are configured locally. The server-only legacy service-role JWT is now valid. The deployed blog upload/read flow confirms the production runtime also has working storage configuration. Never put this key in frontend variables or Git. Existing bundled product photographs remain available independently of Storage. The application rejects public blog buckets.

At 2026-12-07T13:53:14.857Z, a scoped production check passed all eight assertions: product-bucket upload, anonymous product-image read with matching bytes, admin login, temporary unpublished draft creation, public draft denial, deployed blog image upload, anonymous draft-image denial and authenticated image read with matching bytes. Only a new UUID-named product test object and a new temporary private blog draft/image were created. Both test objects and the temporary draft were removed; the admin list confirmed the draft absent and the test session was logged out. No existing product, article or media association was changed and no article was published. Private local evidence: `test-results/production-storage-verification.json`.

Previous recovery verification remains valid: 123 public products, 69 private owner drafts, 278 associated media records, zero-stock ordering blocked, and live admin login verified. Owner confirmation is still needed for stock, missing draft content and two unidentified product categories. This review does not claim those business-data gaps are resolved.
