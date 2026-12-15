// Measures the public catalogue snapshot and the homepage's built-in data for a large shop:
//
//   npx tsx scripts/measure-catalogue.ts [products]     (default 500, each with 3 photos in 2 sizes)
//
// Uses a newly created PostgreSQL cluster with synthetic products; no live credentials or calls.
import { brotliCompressSync, gzipSync } from "node:zlib";
import { startDisposablePostgres } from "./disposable-postgres.js";
import { closePool } from "../src/lib/pg-pool.js";
import { ensureCategoryTree } from "../src/modules/products/category.repository.js";
import { addFixtureProduct } from "./sql-test-fixtures.js";

const count = Number(process.argv[2] ?? 500);
if (!Number.isInteger(count) || count < 1 || count > 5000) throw new Error("Choose 1–5000 synthetic products");
const cluster = await startDisposablePostgres("qleaves_measure",54379);
Object.assign(process.env,{ QLEAVES_DATABASE_PROVIDER:"postgresql", DATABASE_URL:cluster.url,DIRECT_URL:cluster.url,QLEAVES_DATABASE_CA:"",DB_POOL_MAX:"2",QLEAVES_STORAGE_MODE:"local",EMAIL_PROVIDER_API_KEY:"",ORDER_NOTIFICATION_EMAIL:"",GOOGLE_SHEETS_ID:"",GOOGLE_PRIVATE_KEY:"",GOOGLE_SERVICE_ACCOUNT_EMAIL:"",SUPABASE_URL:"",SUPABASE_SECRET_KEY:"",SUPABASE_SERVICE_ROLE_KEY:"",NODE_ENV:"development" });
globalThis.fetch = async () => { throw new Error("Outbound HTTP disabled for measurements"); };
try {
const { buildPublicCatalogue } = await import("../src/lib/catalogue.js");
const { buildHomeBootstrap } = await import("../src/lib/home-bootstrap.js");
const db = cluster.client();
try {
await db.connect();
await cluster.verify(db);
await db.query("BEGIN");
try {
const categoryIds = await ensureCategoryTree(db);
const storage = "https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/product-images/products";
const categories = ["Indoor Plants", "Table Top Plants", "Outdoor Plants", "Gift Plants"];
for (let index = 0; index < count; index += 1) {
  const slug = `measured-plant-${index}`;
  const media = Array.from({ length: 3 }, (_, photo) => {
    const key = crypto.randomUUID();
    return [
      { url: `${storage}/${slug}/catalog-${crypto.randomUUID()}.webp`, altText: `Measured plant ${index} photo ${photo + 1}`, purpose: "catalog", sortOrder: photo * 2, width: 640, height: 800, photoKey: key, contentHash: "a".repeat(64) },
      { url: `${storage}/${slug}/detail-${crypto.randomUUID()}.webp`, altText: `Measured plant ${index} photo ${photo + 1}`, purpose: "detail", sortOrder: photo * 2 + 1, width: 1400, height: 1750, photoKey: key, contentHash: "a".repeat(64) },
    ];
  }).flat();
  await addFixtureProduct(db,{
      slug, sku: `M-${index}`, name: `Measured Plant ${index}`, nameAr: `نبتة القياس ${index}`,
      description: "A leafy plant with glossy leaves that likes bright, indirect light and a weekly drink. ".repeat(5),
      descriptionAr: "نبتة ورقية بأوراق لامعة تحب الضوء الساطع غير المباشر وريًا أسبوعيًا. ".repeat(5),
      category: categories[index % 4], categoryAr: "نباتات داخلية", light: "Bright indirect", lightAr: "إضاءة ساطعة غير مباشرة",
      watering: "When the top soil is dry", wateringAr: "عندما تجف الطبقة العليا من التربة", humidity: "Average", soil: "Free-draining mix",
      temperature: "18 to 30 °C", careLevel: "easy", placement: "indoor", heightCm: 60, sizeNote: "Medium floor plant",
      scientificName: "Plantus measuredus", searchAliases: "measure, test", priceQar: 50 + index, costPrice: 20, published: true, featured: index % 25 === 0,
  }, media, categoryIds.get(["indoor-premium","office-plants","trees","gift-plants"][index%4])!);
}

await db.query("COMMIT");
} catch(error) { await db.query("ROLLBACK").catch(()=>undefined); throw error; }
} finally { await db.end(); }
const catalogue = await buildPublicCatalogue();
const bootstrap = buildHomeBootstrap(catalogue as Parameters<typeof buildHomeBootstrap>[0]);
const size = (label: string, value: unknown) => {
  const text = JSON.stringify(value);
  const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;
  console.log(`${label}: raw ${kb(Buffer.byteLength(text))}, gzip ${kb(gzipSync(text).length)}, brotli ${kb(brotliCompressSync(text).length)}`);
};
console.log(`${catalogue.products.length} products, ${catalogue.products.reduce((sum, product) => sum + product.media.length, 0)} photo files`);
size("Catalogue snapshot (catalogue.json)", catalogue);
size(`Homepage built-in data (${bootstrap.products.length} products)`, bootstrap);
} finally { try { await closePool(); } finally { await cluster.close(); } }
