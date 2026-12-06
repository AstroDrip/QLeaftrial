# Release 1 closure audit — 2026-12-06

Starting state: main at 939cb69, clean. Owner confirmed downloading the reusable component before this audit. Its implementation and archive remain unchanged. No production writes, migrations, deployment or Prompt 2/3 work authorized.

## Requirements matrix (before editing)

| Requirement | Status | Evidence, correction and verification |
| --- | --- | --- |
| Reusable progress asset | Implemented and verified | Six runtime files plus demo/tests in apps/web/src/reusable/threshold-progress; download confirmed; preserve byte-for-byte |
| Exact owner About copy | Conflicting with explicit owner requirement | AboutIntro.tsx paraphrases and splits the supplied text; restore exact English copy and faithful Arabic translation |
| About alignment | Partially implemented | BrandPages.css splits hero/story into different columns; support is separately centered at 860px; page-shell grid gap, hero/story padding and support margin accumulate. Consolidate copy into one reading column, align support to the same container and stack at existing 860px breakpoint; calculate widths and check EN/AR at 320/390/768/1440 |
| Three desktop category cards | Conflicting with explicit owner requirement | home.css sets --rail-cols:4 although HomePage supplies three roots. Set three; (content width - 2 gaps)/3. At 1440px: min(1440,1280)-2*48=1184px; (1184-32)/3=384px |
| Two complete mobile category cards | Implemented but insufficiently verified | Existing container-unit formula and loop use two cards below 1024px. At 320: (288-16)/2=136px; at 390: (358-16)/2=171px; 768: (706.56-16)/2=345.28px. Verify actual gutter overrides before acceptance |
| Carousel autoplay/accessibility | Partially implemented | CategoryRail.tsx supports reduced motion, hover, touch, visibility and focus. Add explicit pause, keyboard navigation and prevent auto/nudge/recenter conflicts. Only HomePage imports this component; product galleries are separate |
| Category images | Implemented but insufficiently verified | Existing square frames reserve space. Retain assets; inspect natural dimensions and subject bounds at final visual stage; no generated replacements |
| Cleanup | Missing | Tracked .tmp_admin_patch.js is a one-off admin string-replacement script (includes invalid JSX); .tsc-output.txt is compiler help output. No repository references found. Remove only these, add exact root ignore patterns. 88 ignored root logs are audit evidence; preserve them and existing test-results, backups, migrations and media |
| Owner taxonomy/order | Implemented and verified locally | Category/ProductCategory, unique productId plus composite key, owner priority/order independent of featured. Re-read corrected CSV: 124 unique assignments, eleven review flags; no new records |
| Owner gaps | Blocked by missing owner information | Workbook: 55 missing entries, five ambiguous names. Four Garden Materials direct-root assignments were explicitly approved earlier; preserve them transparently until owner supplies children |
| Product/media preservation | Implemented and verified on supplied snapshot | Workbook re-read: 124 products, 280 media, 90 zero prices, seven drafts, zero orphan media. Not a live production verification; no source data changes |
| Photography | Blocked by missing owner information | 280 media rows include responsive size variants, not 280 distinct views. Complete distinct-photo coverage calculation below. Existing Monstera/Bougainvillea assets found; filenames alone do not establish Gemini provenance |
| Catalogue/search/cart/product detail | Implemented but insufficiently verified for closure | Current relation queries preserve published-only filtering; product detail uses existing gallery/care components. Run focused search, catalogue, gallery, cart and product tests; preserve zero-price ordering block and metadata |
| Checkout | Implemented and verified locally at checkpoint | Single editable address, pin confirmation, fallback, COD/Fawran; run focused regression after UI work; no real order or payment |
| Blog | Implemented; production dependency outstanding | Public/editor/private draft flows exist; production requires private SUPABASE_BLOG_IMAGE_BUCKET. Test existing privacy suite; never make bucket public |
| Services | Implemented; owner content outstanding | ServicesPage.tsx contains exactly four confirmed services and existing WhatsApp destination; no additional packages or claims |
| Deployment checklist | Partially implemented | Repository has 18 PostgreSQL migrations. Checklist omits 9f_remove_payment_link; add explicit guarded non-additive prerequisite before additive 9g/9h. Do not execute |
| Build/env/migration gate | Implemented but insufficiently verified for closure | Vercel build invokes env validation and read-only migration checker. Preserve config/gate; run safe config/type/build and isolated validator checks. Pending production migrations are an expected gate, not an app build defect |
| Admin financial workflows/integrations | Outside Prompt 1 scope | Preserve current behavior. Payments/Fawran corrections belong to Prompt 2; email/Sheets/retries/backup/Render hardening belong to Prompt 3 |

No edits to implementation preceded this matrix. Planned source changes: AboutIntro.tsx, BrandPages.css, LegalPages.tsx, CategoryRail.tsx, home.css, HomePage.tsx and focused tests. Documentation and exact cleanup paths above are the remaining changes.

## Remaining owner inputs

Garden Materials child list; confirmed identities for Bingonia radicans, Blue bell, Cassia, Kinar sidra tree and Bucida; review of eleven provisional matches. For genuinely missing products: approved name/variety, images, price, description and availability. Related varieties are not synonyms. Founder story and any further service content remain unpublished until supplied.
