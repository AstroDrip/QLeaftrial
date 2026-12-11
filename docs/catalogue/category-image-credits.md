# Category image credits

The six home-page category tiles (`apps/web/public/media/categories/`) are photographs from Unsplash, used under
the [Unsplash License](https://unsplash.com/license) (free for commercial use, no permission needed; credit is
not required but recorded here). Each was downloaded once at 1600px wide on 12 November 2026, cropped square and
saved as 640px and 960px WebP. To change a category's photo, replace its two files (same names) or change the
`image` path in `apps/api/src/lib/shop-categories.ts`.

| Category | File | Photo | Photographer |
| --- | --- | --- | --- |
| Indoor Plants | `indoor-plants-*.webp` | [Fiddle-leaf fig by a window](https://unsplash.com/photos/okNrJQ6Ywgg) | Jenn Buxton |
| Tabletop Plants | `tabletop-plants-*.webp` | [Haworthia in a white bowl](https://unsplash.com/photos/ak3gS5JE-rw) | Grooveland Designs |
| Gift Plants | `gift-plants-*.webp` | [Succulents in white gift boxes](https://unsplash.com/photos/6r-79U9CXw8) | Sajidur Rahman |
| Outdoor Plants | `outdoor-plants-*.webp` | [Flowering bougainvillea](https://unsplash.com/photos/BL3v2MElWiw) | Morgane Le Breton |
| Pots | `pots-*.webp` | [Ceramic pots on wooden shelves](https://unsplash.com/photos/X7HWXvoUrDI) | sq lim |
| Garden Accessories | `garden-accessories-*.webp` | [Trowel with potting soil](https://unsplash.com/photos/BduDcrySLKM) | Neslihan Gunaydin |

## Nine-category homepage (December 2026)

Reuse the existing Indoor Plants image for Indoor Premium, Outdoor Plants image for Flowering Plants, gift image for Gift Plants and garden image for Garden tools & materials. All nine images are distinct; the original roots remain available for navigation and catalogue data. Existing four 480px derivatives are included in the patch. The five new candidate photos are on Unsplash under its standard license (review license, releases and actual crop before publication):

| Stem | Photographer | Photo page |
| --- | --- | --- |
| office-plants | Brooke Balentine | https://unsplash.com/photos/modern-office-interior-with-plants-and-filing-cabinets-PB5-pTZE9H4/ |
| hanging-plants | Tatyana Rubleva | https://unsplash.com/photos/a-potted-succulent-with-long-trailing-stems-I9-LDmEjkqE |
| jasmine-climbers | Jing Bo Wang | https://unsplash.com/photos/white-jasmine-flowers-blooming-among-green-leaves-ItpjGQTVs0w |
| trees | Sixteen Miles Out | https://unsplash.com/photos/a-small-olive-tree-in-a-white-ceramic-pot---ycRdz0b6Q |
| fruits-herbs | Angèle Kamp | https://unsplash.com/photos/potted-basil-and-rose-mary-herb-plants-Bd4L-A5XBJM |

Run `node scripts/prepare-category-images.mjs` from the repository root with installed dependencies and Chrome. It fetches these exact candidates, decodes and center-crops them to 480/640/960px WebP. If network retrieval fails, download the licensed original photos manually to a private directory, name them by the listed stem plus `.jpg`, then pass that directory as the sole argument. Inspect the actual five crops; replace any candidate that does not match the brand or has problematic people/trademarks. Commit only the resulting WebP files, not the source downloads. Build fails if a required variant is missing; deployment never fetches photos remotely. Candidate bytes were not available in the preparation sandbox, so visual approval is outstanding.
