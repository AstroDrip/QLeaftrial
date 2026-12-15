import { first, transaction } from "../src/lib/db-query.js";
import type { ProductRow } from "../src/lib/db-rows.js";
import { insertProductFixture } from "./sql-fixtures.js";
import { closePool, getPool } from "../src/lib/pg-pool.js";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createAdminProductSchema, updateAdminProductSchema } from "../src/modules/admin/admin-product.schemas.js";
import {
  STATUS_ACCESSORY,
  STATUS_DRAFT_COMPLETE,
  STATUS_HOLD,
  STATUS_PROVISIONAL_REVIEW,
  applyProductEnrichment,
  inspectProductEnrichment,
  parseEnrichmentCsv,
  planRowUpdate,
  type EnrichmentRow,
  type ExistingProductContent,
} from "../src/lib/product-enrichment.js";
import { resetDatabase } from "./helpers.js";

function makeRow(overrides: Partial<EnrichmentRow> = {}): EnrichmentRow {
  return {
    id: "prod-1",
    sku: "SP-001",
    name: "Aloe Vera",
    category: "Outdoor Plants",
    description: "Aloe vera forms a neat rosette of thick, water-storing leaves for bright windows.",
    scientificName: "Aloe vera",
    light: "Bright indirect light with gentle morning sun; acclimatise gradually to stronger direct sun.",
    watering: "Allow the potting mix to dry out completely before watering again.",
    humidity: "Low to average humidity; no special humidity treatment is needed.",
    soil: "A gritty cactus and succulent mix with excellent drainage.",
    temperature: "Warm conditions, ideally about 18-32 C; protect from cold.",
    careLevel: "easy",
    heightCm: "45",
    sizeNote: "45 cm with pot",
    placement: "outdoor",
    contentReviewStatus: STATUS_DRAFT_COMPLETE,
    contentReviewNotes: "Editorial note",
    researchSources: "https://example.test",
    previousDescription: "Old description",
    ...overrides,
  };
}

function makeExisting(overrides: Partial<ExistingProductContent> = {}): ExistingProductContent {
  return {
    id: "prod-1",
    sku: "SP-001",
    slug: "aloe-vera",
    name: "Aloe Vera",
    description: "Existing product description that is long enough.",
    scientificName: "Old scientific name",
    light: "Old light",
    watering: "Old watering",
    humidity: "Old humidity",
    soil: "Old soil",
    temperature: "Old temperature",
    careLevel: "moderate",
    updatedAt: new Date("2026-11-01T00:00:00Z"),
    ...overrides,
  };
}

describe("light field 160-character validation", () => {
  it("accepts a light description between 81 and 160 characters in update and create schemas, and rejects over 160", () => {
    const light139 = "Bright, filtered light with gentle morning sun; shield the leaves from harsh afternoon glare and rotate the pot occasionally for even growth.";
    expect(light139.length).toBeGreaterThan(80);
    expect(light139.length).toBeLessThanOrEqual(160);

    const updateOk = updateAdminProductSchema.safeParse({ light: light139 });
    expect(updateOk.success).toBe(true);

    const createOk = createAdminProductSchema.safeParse({
      name: "Areca Palm",
      slug: "areca-palm",
      sku: "SP-11278",
      description: "A graceful indoor palm with arching fronds for bright living spaces.",
      category: "Indoor Plants",
      light: light139,
      priceQar: 120,
      costPrice: 60,
    });
    expect(createOk.success).toBe(true);

    const tooLong = "x".repeat(161);
    expect(updateAdminProductSchema.safeParse({ light: tooLong }).success).toBe(false);
    expect(
      createAdminProductSchema.safeParse({
        name: "Areca Palm",
        slug: "areca-palm",
        sku: "SP-11278",
        description: "A graceful indoor palm with arching fronds for bright living spaces.",
        category: "Indoor Plants",
        light: tooLong,
        priceQar: 120,
        costPrice: 60,
      }).success,
    ).toBe(false);
  });
});

describe("parseEnrichmentCsv", () => {
  it("parses quoted fields, embedded newlines, BOM, and escaped quotes", () => {
    const csv = [
      "\uFEFFid,sku,name,category,description,scientificName,light,watering,humidity,soil,temperature,careLevel,heightCm,sizeNote,placement,contentReviewStatus,contentReviewNotes,researchSources,previousDescription",
      'id-1,SKU-1,"Plant, ""Special""",Indoor,"Line one.\nLine two with ""quotes"".",Ficus lyrata,"Bright, filtered light",Water weekly,Average,"Peat-free, airy",18-28 C,moderate,100,"100 cm",indoor,Draft complete — verify live specimen and seller size,Note,https://rhs.org,"Old\nDesc"',
    ].join("\n");

    const rows = parseEnrichmentCsv(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('Plant, "Special"');
    expect(rows[0].description).toBe('Line one.\nLine two with "quotes".');
    expect(rows[0].light).toBe("Bright, filtered light");
    expect(rows[0].previousDescription).toBe("Old\nDesc");
  });
});

describe("planRowUpdate status rules and blank preservation", () => {
  it("skips hold rows completely", () => {
    const plan = planRowUpdate(makeRow({ contentReviewStatus: STATUS_HOLD }), makeExisting());
    expect(plan.action).toBe("hold");
    expect(plan.patch).toEqual({});
  });

  it("excludes scientificName for provisional/genus-level identity rows", () => {
    const plan = planRowUpdate(
      makeRow({ contentReviewStatus: STATUS_PROVISIONAL_REVIEW, scientificName: "Monstera deliciosa (probable)" }),
      makeExisting(),
    );
    expect(plan.action).toBe("provisional");
    expect(plan.provisionalScientificNameSkipped).toBe(true);
    expect(plan.patch.scientificName).toBeUndefined();
    expect(plan.patch.description).toBeTruthy();
    expect(plan.patch.light).toBeTruthy();
    expect(plan.patch.watering).toBeTruthy();
  });

  it("updates description only for accessory rows and never assigns plant-care fields", () => {
    const plan = planRowUpdate(
      makeRow({ contentReviewStatus: STATUS_ACCESSORY }),
      makeExisting({ light: null, watering: null, humidity: null, soil: null, temperature: null, careLevel: null, scientificName: null }),
    );
    expect(plan.action).toBe("accessory");
    expect(Object.keys(plan.patch)).toEqual(["description"]);
  });

  it("preserves existing database values when CSV fields are blank", () => {
    const plan = planRowUpdate(
      makeRow({ light: "   ", watering: "", humidity: "", soil: "", temperature: "", careLevel: "", scientificName: "" }),
      makeExisting(),
    );
    expect(plan.patch.light).toBeUndefined();
    expect(plan.patch.watering).toBeUndefined();
    expect(plan.patch.scientificName).toBeUndefined();
    expect(plan.patch.description).toBeTruthy();
  });
});

describe("enrichment dry-run and transactional apply (SQLite test DB)", () => {
  beforeEach(resetDatabase);
  afterAll(() => closePool());

  async function seedFourProducts() {
    const base = {
      description: "Initial description long enough for schema.",
      descriptionAr: "وصف عربي محفوظ",
      category: "Indoor Plants",
      categoryAr: "نباتات داخلية",
      light: "Initial light",
      lightAr: "إضاءة عربية محفوظة",
      priceQar: 100,
      costPrice: 50,
      published: true,
      featured: true,
      scientificName: "Initial scientificus",
      watering: "Initial watering",
      humidity: "Initial humidity",
      soil: "Initial soil",
      temperature: "Initial temperature",
      careLevel: "moderate",
      heightCm: 95,
      sizeNote: "Keep existing size note",
      placement: "indoor",
      needsReview: true,
      reviewNote: "Keep existing review note",
    };

    const specs = [
      { id: "p-complete", slug: "p-complete", sku: "SP-101", name: "Complete Plant" },
      { id: "p-provisional", slug: "p-provisional", sku: "SP-102", name: "Provisional Plant" },
      { id: "p-accessory", slug: "p-accessory", sku: "SP-103", name: "Plant Pot" },
      { id: "p-hold", slug: "p-hold", sku: "SP-104", name: "Hold Plant" },
    ];

    for (const spec of specs) {
      await insertProductFixture({ ...base, ...spec });
    }
  }

  it("dry-run reports accurate counts and makes zero database writes", async () => {
    await seedFourProducts();
    const rows = [
      makeRow({ id: "p-complete", sku: "SP-101", contentReviewStatus: STATUS_DRAFT_COMPLETE, scientificName: "Verified species" }),
      makeRow({ id: "p-provisional", sku: "SP-102", contentReviewStatus: STATUS_PROVISIONAL_REVIEW, scientificName: "Provisional sp." }),
      makeRow({ id: "p-accessory", sku: "SP-103", contentReviewStatus: STATUS_ACCESSORY, description: "Durable ceramic pot with drainage hole for indoor plants." }),
      makeRow({ id: "p-hold", sku: "SP-104", contentReviewStatus: STATUS_HOLD, description: "Should never be applied." }),
    ];

    const report = await inspectProductEnrichment(getPool(), rows, 4);
    expect(report.issues).toEqual([]);
    expect(report.exactIdSkuMatches).toBe(4);
    expect(report.rowsToUpdate).toBe(3);
    expect(report.holdsSkipped).toBe(1);
    expect(report.accessoriesDescriptionOnly).toBe(1);
    expect(report.provisionalScientificNamesSkipped).toBe(1);
    expect(report.fieldUpdateCounts.scientificName).toBe(1);
    expect(report.fieldUpdateCounts.description).toBe(3);
    expect(report.fieldUpdateCounts.light).toBe(2);

    const unchanged = await first<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",["p-complete"]);
    expect(unchanged?.description).toBe("Initial description long enough for schema.");
    expect(unchanged?.scientificName).toBe("Initial scientificus");
  });

  it("aborts when ID and SKU do not match exactly", async () => {
    await seedFourProducts();
    const rows = [
      makeRow({ id: "p-complete", sku: "WRONG-SKU" }),
      makeRow({ id: "p-provisional", sku: "SP-102" }),
      makeRow({ id: "p-accessory", sku: "SP-103" }),
      makeRow({ id: "p-hold", sku: "SP-104" }),
    ];

    const report = await inspectProductEnrichment(getPool(), rows, 4);
    expect(report.issues.length).toBeGreaterThan(0);
    expect(report.mismatches[0]).toContain("SKU mismatch");
    await expect(transaction((tx) => applyProductEnrichment(tx, rows, 4))).rejects.toThrow(/Enrichment validation failed/);
  });

  it("applies allowed fields transactionally while preserving excluded and hold fields", async () => {
    await seedFourProducts();
    const rows = [
      makeRow({ id: "p-complete", sku: "SP-101", contentReviewStatus: STATUS_DRAFT_COMPLETE, scientificName: "Verified species" }),
      makeRow({ id: "p-provisional", sku: "SP-102", contentReviewStatus: STATUS_PROVISIONAL_REVIEW, scientificName: "Provisional sp." }),
      makeRow({ id: "p-accessory", sku: "SP-103", contentReviewStatus: STATUS_ACCESSORY, description: "Durable ceramic pot with drainage hole for indoor plants." }),
      makeRow({ id: "p-hold", sku: "SP-104", contentReviewStatus: STATUS_HOLD, description: "Should never be applied." }),
    ];

    const summary = await transaction((tx) => applyProductEnrichment(tx, rows, 4));
    expect(summary.updatedCount).toBe(3);
    expect(summary.holdsSkipped).toBe(1);

    const complete = await first<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",["p-complete"]);
    expect(complete?.scientificName).toBe("Verified species");
    expect(complete?.heightCm).toBe(95);
    expect(complete?.sizeNote).toBe("Keep existing size note");
    expect(complete?.placement).toBe("indoor");
    expect(complete?.descriptionAr).toBe("وصف عربي محفوظ");
    expect(complete?.needsReview).toBe(true);

    const provisional = await first<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",["p-provisional"]);
    expect(provisional?.scientificName).toBe("Initial scientificus");
    expect(provisional?.light).toBe(rows[1].light);

    const accessory = await first<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",["p-accessory"]);
    expect(accessory?.description).toBe("Durable ceramic pot with drainage hole for indoor plants.");
    expect(accessory?.light).toBe("Initial light");
    expect(accessory?.watering).toBe("Initial watering");

    const hold = await first<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",["p-hold"]);
    expect(hold?.description).toBe("Initial description long enough for schema.");
  });
});
