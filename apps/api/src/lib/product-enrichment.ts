import type { Prisma } from "../../generated/sqlite/index.js";

export const EXPECTED_ENRICHMENT_ROW_COUNT = 192;

export const STATUS_DRAFT_COMPLETE = "Draft complete — verify live specimen and seller size";
export const STATUS_PROVISIONAL_REVIEW = "Review — provisional/genus-level identity";
export const STATUS_ACCESSORY = "Accessory — seller specification needed";
export const STATUS_HOLD = "Hold — identity confirmation required";

const VALID_CARE_LEVELS = new Set(["easy", "moderate", "demanding"]);

const FIELD_LIMITS = {
  description: { min: 10, max: 2000 },
  scientificName: { min: 2, max: 120 },
  light: { min: 2, max: 160 },
  watering: { min: 2, max: 200 },
  humidity: { min: 2, max: 200 },
  soil: { min: 2, max: 200 },
  temperature: { min: 2, max: 200 },
} as const;

export type EnrichmentField = keyof typeof FIELD_LIMITS | "careLevel";

export type EnrichmentRow = {
  id: string;
  sku: string;
  name: string;
  category: string;
  description: string;
  scientificName: string;
  light: string;
  watering: string;
  humidity: string;
  soil: string;
  temperature: string;
  careLevel: string;
  heightCm: string;
  sizeNote: string;
  placement: string;
  contentReviewStatus: string;
  contentReviewNotes: string;
  researchSources: string;
  previousDescription: string;
};

export type ExistingProductContent = {
  id: string;
  sku: string;
  slug: string;
  name: string;
  description: string;
  scientificName: string | null;
  light: string | null;
  watering: string | null;
  humidity: string | null;
  soil: string | null;
  temperature: string | null;
  careLevel: string | null;
  updatedAt: Date;
};

export type ProductEnrichmentPatch = {
  description?: string;
  scientificName?: string;
  light?: string;
  watering?: string;
  humidity?: string;
  soil?: string;
  temperature?: string;
  careLevel?: string;
};

export type EnrichmentSample = {
  id: string;
  sku: string;
  name: string;
  status: string;
  before: Partial<Record<EnrichmentField, string | null>>;
  after: ProductEnrichmentPatch;
};

export type EnrichmentDryRunReport = {
  mode: "dry-run";
  inputRowCount: number;
  expectedRowCount: number;
  uniqueIdCount: number;
  uniqueSkuCount: number;
  databaseProductCount: number;
  exactIdSkuMatches: number;
  mismatches: string[];
  issues: string[];
  limitViolations: string[];
  rowsToUpdate: number;
  holdsSkipped: number;
  accessoriesDescriptionOnly: number;
  provisionalScientificNamesSkipped: number;
  unchangedRows: number;
  fieldUpdateCounts: Record<EnrichmentField, number>;
  samples: EnrichmentSample[];
};

const REQUIRED_COLUMNS = [
  "id",
  "sku",
  "name",
  "category",
  "description",
  "scientificName",
  "light",
  "watering",
  "humidity",
  "soil",
  "temperature",
  "careLevel",
  "contentReviewStatus",
] as const;

/** RFC-4180 CSV parser: handles UTF-8 BOM, quoted commas/newlines, CRLF, and doubled quotes. */
export function parseEnrichmentCsv(text: string): EnrichmentRow[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const cleaned = text.replace(/^\uFEFF/, "");

  for (let i = 0; i < cleaned.length; i += 1) {
    const char = cleaned[i];
    if (char === '"') {
      if (quoted && cleaned[i + 1] === '"') {
        field += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (!quoted && (char === "," || char === "\n")) {
      row.push(field.replace(/\r$/, ""));
      field = "";
      if (char === "\n") {
        if (row.some((cell) => cell.length > 0)) rows.push(row);
        row = [];
      }
    } else {
      field += char;
    }
  }

  if (quoted) throw new Error("Unclosed CSV quotation");
  if (field.length > 0 || row.length > 0) {
    row.push(field.replace(/\r$/, ""));
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }

  const headers = rows.shift() ?? [];
  const missing = REQUIRED_COLUMNS.filter((col) => !headers.includes(col));
  if (missing.length > 0) {
    throw new Error(`Missing required CSV columns: ${missing.join(", ")}`);
  }

  return rows.map((values, index) => {
    if (values.length !== headers.length) {
      throw new Error(`Invalid CSV row width at data row ${index + 1}: expected ${headers.length}, got ${values.length}`);
    }
    return Object.fromEntries(headers.map((header, colIndex) => [header, values[colIndex] ?? ""])) as EnrichmentRow;
  });
}

function validateFieldValue(field: EnrichmentField, value: string, rowLabel: string): string | null {
  if (field === "careLevel") {
    if (!VALID_CARE_LEVELS.has(value)) {
      return `${rowLabel}: careLevel "${value}" is not one of easy, moderate, demanding`;
    }
    return null;
  }
  const { min, max } = FIELD_LIMITS[field];
  if (value.length < min || value.length > max) {
    return `${rowLabel}: ${field} length ${value.length} is outside ${min}..${max}`;
  }
  return null;
}

export function planRowUpdate(
  row: EnrichmentRow,
  existing: ExistingProductContent,
): {
  action: "hold" | "accessory" | "provisional" | "complete";
  patch: ProductEnrichmentPatch;
  provisionalScientificNameSkipped: boolean;
  limitViolations: string[];
} {
  const status = row.contentReviewStatus.trim();
  const rowLabel = `${row.id} (${row.sku})`;

  if (status === STATUS_HOLD) {
    return { action: "hold", patch: {}, provisionalScientificNameSkipped: false, limitViolations: [] };
  }

  let allowedFields: EnrichmentField[];
  let action: "accessory" | "provisional" | "complete";
  let provisionalScientificNameSkipped = false;

  if (status === STATUS_ACCESSORY) {
    action = "accessory";
    allowedFields = ["description"];
  } else if (status === STATUS_PROVISIONAL_REVIEW) {
    action = "provisional";
    allowedFields = ["description", "light", "watering", "humidity", "soil", "temperature", "careLevel"];
    if (row.scientificName.trim().length > 0) provisionalScientificNameSkipped = true;
  } else if (status === STATUS_DRAFT_COMPLETE) {
    action = "complete";
    allowedFields = ["description", "scientificName", "light", "watering", "humidity", "soil", "temperature", "careLevel"];
  } else {
    throw new Error(`Unsupported contentReviewStatus "${status}" for ${rowLabel}`);
  }

  const patch: ProductEnrichmentPatch = {};
  const limitViolations: string[] = [];

  for (const field of allowedFields) {
    const raw = row[field];
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed) continue; // Blank CSV cells preserve existing DB values.

    const violation = validateFieldValue(field, trimmed, rowLabel);
    if (violation) limitViolations.push(violation);

    if (existing[field] !== trimmed) {
      patch[field] = trimmed;
    }
  }

  return { action, patch, provisionalScientificNameSkipped, limitViolations };
}

export async function inspectProductEnrichment(
  db: Prisma.TransactionClient | { product: Prisma.TransactionClient["product"] },
  rows: EnrichmentRow[],
  expectedRowCount = EXPECTED_ENRICHMENT_ROW_COUNT,
): Promise<EnrichmentDryRunReport> {
  const products = (await db.product.findMany({
    orderBy: { id: "asc" },
    select: {
      id: true,
      sku: true,
      slug: true,
      name: true,
      description: true,
      scientificName: true,
      light: true,
      watering: true,
      humidity: true,
      soil: true,
      temperature: true,
      careLevel: true,
      updatedAt: true,
    },
  })) as ExistingProductContent[];

  const uniqueIds = new Set(rows.map((r) => r.id.trim()).filter(Boolean));
  const uniqueSkus = new Set(rows.map((r) => r.sku.trim()).filter(Boolean));

  const issues: string[] = [];
  const mismatches: string[] = [];
  const limitViolations: string[] = [];

  if (rows.length !== expectedRowCount) {
    issues.push(`Expected ${expectedRowCount} input rows, got ${rows.length}`);
  }
  if (uniqueIds.size !== rows.length) {
    issues.push(`Expected ${rows.length} unique non-empty IDs, got ${uniqueIds.size}`);
  }
  if (uniqueSkus.size !== rows.length) {
    issues.push(`Expected ${rows.length} unique non-empty SKUs, got ${uniqueSkus.size}`);
  }
  if (products.length !== rows.length) {
    issues.push(`Database product count (${products.length}) does not match CSV row count (${rows.length})`);
  }

  const byId = new Map(products.map((product) => [product.id, product]));
  const matchedDbIds = new Set<string>();
  let exactIdSkuMatches = 0;

  let rowsToUpdate = 0;
  let holdsSkipped = 0;
  let accessoriesDescriptionOnly = 0;
  let provisionalScientificNamesSkipped = 0;
  let unchangedRows = 0;

  const fieldUpdateCounts: Record<EnrichmentField, number> = {
    description: 0,
    scientificName: 0,
    light: 0,
    watering: 0,
    humidity: 0,
    soil: 0,
    temperature: 0,
    careLevel: 0,
  };

  const samples: EnrichmentSample[] = [];
  const sampleActionSeen = new Set<string>();

  for (const row of rows) {
    const id = row.id.trim();
    const sku = row.sku.trim();
    const existing = byId.get(id);

    if (!existing) {
      mismatches.push(`Missing in DB: id=${id}, sku=${sku}`);
      continue;
    }
    if (existing.sku !== sku) {
      mismatches.push(`SKU mismatch for id=${id}: CSV="${sku}", DB="${existing.sku}"`);
      continue;
    }

    exactIdSkuMatches += 1;
    matchedDbIds.add(existing.id);

    const plan = planRowUpdate(row, existing);
    limitViolations.push(...plan.limitViolations);

    if (plan.provisionalScientificNameSkipped) provisionalScientificNamesSkipped += 1;

    if (plan.action === "hold") {
      holdsSkipped += 1;
      continue;
    }

    if (plan.action === "accessory") accessoriesDescriptionOnly += 1;

    const patchKeys = Object.keys(plan.patch) as EnrichmentField[];
    if (patchKeys.length > 0) {
      rowsToUpdate += 1;
      for (const key of patchKeys) {
        fieldUpdateCounts[key] += 1;
      }

      if (samples.length < 5 && (!sampleActionSeen.has(plan.action) || samples.length >= 3)) {
        sampleActionSeen.add(plan.action);
        const before: Partial<Record<EnrichmentField, string | null>> = {};
        for (const key of patchKeys) before[key] = existing[key];
        samples.push({
          id: existing.id,
          sku: existing.sku,
          name: existing.name,
          status: row.contentReviewStatus.trim(),
          before,
          after: plan.patch,
        });
      }
    } else {
      unchangedRows += 1;
    }
  }

  for (const product of products) {
    if (!matchedDbIds.has(product.id)) {
      mismatches.push(`Unmatched DB product: id=${product.id}, sku=${product.sku}`);
    }
  }

  if (mismatches.length > 0) {
    issues.push(`Identity mismatches found (${mismatches.length})`);
  }
  if (limitViolations.length > 0) {
    issues.push(`Field limit violations found (${limitViolations.length})`);
  }

  return {
    mode: "dry-run",
    inputRowCount: rows.length,
    expectedRowCount,
    uniqueIdCount: uniqueIds.size,
    uniqueSkuCount: uniqueSkus.size,
    databaseProductCount: products.length,
    exactIdSkuMatches,
    mismatches,
    issues,
    limitViolations,
    rowsToUpdate,
    holdsSkipped,
    accessoriesDescriptionOnly,
    provisionalScientificNamesSkipped,
    unchangedRows,
    fieldUpdateCounts,
    samples,
  };
}

export function buildEnrichmentBackup(products: ExistingProductContent[], createdAt = new Date()) {
  return {
    createdAt: createdAt.toISOString(),
    productCount: products.length,
    products: products.map((product) => ({
      id: product.id,
      sku: product.sku,
      slug: product.slug,
      name: product.name,
      description: product.description,
      scientificName: product.scientificName,
      light: product.light,
      watering: product.watering,
      humidity: product.humidity,
      soil: product.soil,
      temperature: product.temperature,
      careLevel: product.careLevel,
      updatedAt: product.updatedAt.toISOString(),
    })),
  };
}

export async function applyProductEnrichment(
  tx: Prisma.TransactionClient,
  rows: EnrichmentRow[],
  expectedRowCount = EXPECTED_ENRICHMENT_ROW_COUNT,
): Promise<{
  updatedCount: number;
  holdsSkipped: number;
  accessoriesDescriptionOnly: number;
  provisionalScientificNamesSkipped: number;
  unchangedRows: number;
  fieldUpdateCounts: Record<EnrichmentField, number>;
}> {
  const report = await inspectProductEnrichment(tx, rows, expectedRowCount);
  if (report.issues.length > 0) {
    throw new Error(`Enrichment validation failed:\n${[...report.issues, ...report.mismatches.slice(0, 10), ...report.limitViolations.slice(0, 10)].join("\n")}`);
  }

  const products = (await tx.product.findMany({
    select: {
      id: true,
      sku: true,
      slug: true,
      name: true,
      description: true,
      scientificName: true,
      light: true,
      watering: true,
      humidity: true,
      soil: true,
      temperature: true,
      careLevel: true,
      updatedAt: true,
    },
  })) as ExistingProductContent[];
  const byId = new Map(products.map((product) => [product.id, product]));

  let updatedCount = 0;
  for (const row of rows) {
    const existing = byId.get(row.id.trim())!;
    const plan = planRowUpdate(row, existing);
    if (plan.action === "hold" || Object.keys(plan.patch).length === 0) continue;

    await tx.product.update({
      where: { id: existing.id },
      data: plan.patch,
    });
    updatedCount += 1;
  }

  return {
    updatedCount,
    holdsSkipped: report.holdsSkipped,
    accessoriesDescriptionOnly: report.accessoriesDescriptionOnly,
    provisionalScientificNamesSkipped: report.provisionalScientificNamesSkipped,
    unchangedRows: report.unchangedRows,
    fieldUpdateCounts: report.fieldUpdateCounts,
  };
}
