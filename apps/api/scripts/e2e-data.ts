import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Test plants and orders for the browser journeys (scripts/e2e-server.ts). Made-up names ("E2E ..."), made-up
// customers at example.test addresses; photos are the storefront's own plant photo files.
const mediaFolder = fileURLToPath(new URL("../../web/public/media/plants/", import.meta.url));
export const E2E_PHOTOS = readdirSync(mediaFolder).filter((name) => name.endsWith("-640.webp")).sort().map((name) => `/media/plants/${name}`);

// Decode only the dimensions of the shipped WebP fixtures. Refuse missing/invalid files.
// This is fixture metadata, not the production upload validator.
export function fixtureWebpDimensions(bytes: Buffer): { width: number; height: number } {
  if (bytes.length < 30 || bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WEBP") throw new Error("Invalid fixture WebP header");
  const chunk = bytes.toString("ascii", 12, 16);
  let width = 0, height = 0;
  if (chunk === "VP8X") {
    width = 1 + bytes.readUIntLE(24, 3); height = 1 + bytes.readUIntLE(27, 3);
  } else if (chunk === "VP8 " && bytes.subarray(23, 26).equals(Buffer.from([0x9d, 0x01, 0x2a]))) {
    width = bytes.readUInt16LE(26) & 0x3fff; height = bytes.readUInt16LE(28) & 0x3fff;
  } else if (chunk === "VP8L" && bytes[20] === 0x2f) {
    width = 1 + (((bytes[22] & 0x3f) << 8) | bytes[21]);
    height = 1 + (((bytes[24] & 0x0f) << 10) | (bytes[23] << 2) | (bytes[22] >> 6));
  }
  if (!width || !height) throw new Error("Unsupported fixture WebP dimensions");
  return { width, height };
}
const fixtureDimensions = new Map(E2E_PHOTOS.map(url => [url, fixtureWebpDimensions(readFileSync(new URL(`../../web/public${url}`, import.meta.url)))]));

const LIGHTS = [["Bright indirect", "إضاءة ساطعة غير مباشرة"], ["Medium indirect", "إضاءة متوسطة غير مباشرة"], ["Low to bright indirect", "إضاءة منخفضة إلى ساطعة غير مباشرة"], ["Full sun", "شمس كاملة"]] as const;
const CATEGORIES = [["Indoor Plants", "نباتات داخلية"], ["Indoor Plants", "نباتات داخلية"], ["Outdoor Plants", "نباتات خارجية"], ["Table Top Plants", "نباتات مكتبية"]] as const;

function photos(name: string, index: number, count: number) {
  return Array.from({ length: count }, (_, photo) => {
    const url = index === 200 ? "/media/plants/hybrid-bougainvillea-1-640.webp" : E2E_PHOTOS[(index * 3 + photo) % E2E_PHOTOS.length];
    const photoKey = `e2e-${index}-${photo}`;
    const dimensions = fixtureDimensions.get(url);
    if (!dimensions) throw new Error(`Fixture dimensions missing: ${url}`);
    return [
      { url, altText: `${name} photo ${photo + 1}`, purpose: "catalog", sortOrder: photo * 2, photoKey, ...dimensions },
      { url, altText: `${name} photo ${photo + 1}`, purpose: "detail", sortOrder: photo * 2 + 1, photoKey, ...dimensions },
    ];
  }).flat();
}

export function e2eProducts() {
  const base = Date.UTC(2026, 9, 1);
  const plants = Array.from({ length: 96 }, (_, index) => {
    const number = String(index + 1).padStart(3, "0");
    const name = `E2E Plant ${number}`;
    const [category, categoryAr] = CATEGORIES[index % CATEGORIES.length];
    const [light, lightAr] = LIGHTS[index % LIGHTS.length];
    return {
      slug: `e2e-plant-${number}`, sku: `E2E-${number}`, name, nameAr: `نبتة اختبار ${number}`,
      description: `${name} is a made-up plant used by the browser tests.`, descriptionAr: `نبتة اختبار ${number} تُستخدم في اختبارات المتصفح.`,
      category, categoryAr, light, lightAr, priceQar: 40 + index, costPrice: 10, published: true,
      careLevel: ["easy", "moderate", "demanding"][index % 3], placement: category === "Outdoor Plants" ? "outdoor" : "indoor",
      heightCm: [25, 60, 130][index % 3], createdAt: new Date(base + index * 3_600_000),
      media: photos(name, index, (index % 3) + 1),
    };
  });
  const special = [
    {
      slug: "e2e-care-fern", sku: "E2E-CARE", name: "E2E Care Fern", nameAr: "سرخس العناية للاختبار",
      description: "A made-up fern with every care detail filled in.", descriptionAr: "سرخس للاختبار بكل تفاصيل العناية.",
      category: "Indoor Plants", categoryAr: "نباتات داخلية", light: "Medium indirect", lightAr: "إضاءة متوسطة غير مباشرة",
      watering: "Keep the soil lightly moist", wateringAr: "حافظ على رطوبة التربة قليلًا", humidity: "Likes humid air", humidityAr: "يحب الهواء الرطب",
      soil: "Peat-based mix", soilAr: "خلطة أساسها البيتموس", temperature: "18 to 28 °C", temperatureAr: "من 18 إلى 28 درجة مئوية",
      careLevel: "moderate", placement: "indoor", priceQar: 85, costPrice: 20, published: true, createdAt: new Date(Date.UTC(2026, 8, 1)),
      media: photos("E2E Care Fern", 200, 1),
    },
    {
      slug: "e2e-outdoor-palm", sku: "E2E-PALM", name: "E2E Outdoor Palm", nameAr: "نخلة خارجية للاختبار",
      description: "A made-up tall palm for the garden.", descriptionAr: "نخلة طويلة للحديقة للاختبار.",
      category: "Outdoor Plants", categoryAr: "نباتات خارجية", light: "Full sun", lightAr: "شمس كاملة",
      placement: "outdoor", heightCm: 150, potIncluded: false, sizeNote: "Tall palm, about shoulder height", sizeNoteAr: "نخلة طويلة بارتفاع الكتف تقريبًا",
      handlingNote: "Delivered upright by two people", handlingNoteAr: "تُوصَل واقفة بواسطة شخصين",
      priceQar: 450, costPrice: 200, published: true, createdAt: new Date(Date.UTC(2026, 8, 2)), media: photos("E2E Outdoor Palm", 201, 2),
    },
  ];
  const photoFree = ["phone", "desktop"].map(project => ({
    ...special[0], slug: `e2e-no-photo-${project}`, sku: `E2E-NO-PHOTO-${project}`, name: `E2E No Photo ${project}`, media: [],
  }));
  return [...plants, ...special, ...photoFree];
}

/** Thirty orders spread over every status, a few days apart, for the admin lists. */
export function e2eOrders(products: Array<{ id: string; name: string; sku: string; priceQar: number }>) {
  const statuses = ["PENDING", "CONFIRMED", "DELIVERED", "CANCELLED"] as const;
  return Array.from({ length: 30 }, (_, index) => {
    const product = products[index % products.length];
    const quantity = (index % 3) + 1;
    const status = index < 27 ? "PENDING" : statuses[index - 26];
    return {
      orderNumber: `QL-E2E-${String(index + 1).padStart(3, "0")}`,
      customerName: `Test Customer ${String(index + 1).padStart(2, "0")}`, phone: `+974 5000 ${String(1000 + index)}`, email: `customer${index + 1}@example.test`,
      addressLine1: "Building 1, Street 1", area: "Doha", paymentMethod: "COD", status, paymentStatus: index % 2 ? "PAID" : "PENDING",
      subtotalQar: product.priceQar * quantity, deliveryFeeQar: 0, createdAt: new Date(Date.UTC(2026, 10, 1) + index * 4 * 3_600_000),
      items: { create: [{ productId: product.id, productName: product.name, sku: product.sku, unitPriceQar: product.priceQar, quantity }] },
    };
  });
}
