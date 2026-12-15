import { publicCategoryFields } from "../../lib/category-hierarchy.js";
import { publicSearchRows, publicSearchVersion } from "./public-product.repository.js";
import { buildProductSearchIndex, searchProductIndex, type ProductSearchIndex, type SearchHit } from "../../lib/product-search.js";

// The search index over published products, built from the database and reused until the published products
// change. Each search first asks the database one tiny question (how many published products, and when the
// latest was changed); only when that answer differs is the index rebuilt. Only the searchable text is read,
// and none of it is sent to customers.

let cached: { index: ProductSearchIndex; version: string } | null = null;
let building: { promise: Promise<ProductSearchIndex>; version: string } | null = null;

export function invalidateProductSearchIndex(): void {
  cached = null;
}

async function currentIndex(): Promise<ProductSearchIndex> {
  const version = await publicSearchVersion();
  if (cached?.version === version) return cached.index;
  if (building?.version === version) return building.promise;
  const promise = publicSearchRows()
    .then((products) => {
      const index = buildProductSearchIndex(products.map(product => ({ ...product, ...publicCategoryFields(product.categories) })));
      cached = { index, version };
      return index;
    })
    .finally(() => {
      if (building?.promise === promise) building = null;
    });
  building = { promise, version };
  return promise;
}

export async function searchPublishedProducts(query: string): Promise<SearchHit[]> {
  return searchProductIndex(await currentIndex(), query);
}
