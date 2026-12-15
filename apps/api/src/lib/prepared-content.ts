// The supplied ready file is the only source of updates. The master file is used only to validate membership.
export const CONTENT_FIELDS = ["description", "descriptionAr", "light", "lightAr", "watering", "wateringAr", "humidity", "humidityAr", "soil", "soilAr", "temperature", "temperatureAr", "careLevel", "handlingNote", "handlingNoteAr"] as const;
type Field = typeof CONTENT_FIELDS[number];
type Values = Record<Field, string | null> & { description: string };
export type PreparedRow = { id: string; slug: string; sku: string; updatedAt: Date; old: Values; next: Values; status: string };

export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = []; let row: string[] = []; let field = ""; let quoted = false;
  const input = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (c === '"') { if (quoted && input[i + 1] === '"') { field += '"'; i++; } else quoted = !quoted; }
    else if (!quoted && (c === "," || c === "\n")) { row.push(field.replace(/\r$/, "")); field = ""; if (c === "\n") { if (row.some(Boolean)) rows.push(row); row = []; } }
    else field += c;
  }
  if (quoted) throw new Error("Unclosed CSV quotation");
  if (field || row.length) { row.push(field.replace(/\r$/, "")); rows.push(row); }
  const headers = rows.shift() ?? [];
  if (new Set(headers).size !== headers.length) throw new Error("Duplicate CSV columns");
  return rows.map((values, index) => { if (values.length !== headers.length) throw new Error(`Invalid CSV row ${index + 2}`); return Object.fromEntries(headers.map((name, i) => [name, values[i]])); });
}

function values(raw: string): Values {
  const result: unknown = JSON.parse(raw);
  if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error("Invalid content object");
  const record = result as Record<string, unknown>;
  if (Object.keys(record).length !== CONTENT_FIELDS.length || CONTENT_FIELDS.some(key => !(key in record)) || Object.keys(record).some(key => !CONTENT_FIELDS.includes(key as Field))) throw new Error("Content fields do not match the allowed list");
  for (const key of CONTENT_FIELDS) if (record[key] !== null && typeof record[key] !== "string") throw new Error(`Invalid ${key}`);
  if (typeof record.description !== "string" || !record.description) throw new Error("English description is required");
  if (record.careLevel !== null && !["easy", "moderate", "demanding"].includes(record.careLevel as string)) throw new Error("Invalid care difficulty");
  return record as Values;
}

export function prepareRows(masterText: string, readyText: string): { ready: PreparedRow[]; held: string[] } {
  const master = parseCsv(masterText); const ready = parseCsv(readyText);
  const unique = (rows: Record<string, string>[]) => new Set(rows.map(r => r.id)).size === rows.length && rows.every(r => r.id && r.slug && r.sku);
  if (master.length !== 193 || ready.length !== 167 || !unique(master) || !unique(ready)) throw new Error("Expected 193 unique master and 167 unique ready products");
  const byId = new Map(master.map(row => [row.id, row]));
  const held = master.filter(row => row.apply_status === "HOLD_IDENTITY").map(row => row.id);
  if (held.length !== 26 || master.some(row => !["HOLD_IDENTITY", "READY_AFTER_APPROVAL", "READY_DESCRIPTION_ONLY"].includes(row.apply_status))) throw new Error("Unexpected master statuses");
  const prepared = ready.map(row => {
    const reference = byId.get(row.id);
    if (!reference || reference.apply_status === "HOLD_IDENTITY" || !["READY_AFTER_APPROVAL", "READY_DESCRIPTION_ONLY"].includes(row.apply_status)) throw new Error(`Ineligible product ${row.id}`);
    for (const key of ["slug", "sku", "snapshotUpdatedAt", "apply_status", "old_fields_json", "new_fields_json"]) if (row[key] !== reference[key]) throw new Error(`Master mismatch ${row.id}: ${key}`);
    if (!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d{1,3})?$/.test(row.snapshotUpdatedAt)) throw new Error(`Invalid timestamp ${row.id}`);
    const updatedAt = new Date(row.snapshotUpdatedAt.replace(" ", "T") + "Z");
    const old = values(row.old_fields_json); const next = values(row.new_fields_json);
    if (row.apply_status === "READY_DESCRIPTION_ONLY" && CONTENT_FIELDS.some(key => key !== "description" && key !== "descriptionAr" && next[key] !== null)) throw new Error(`Nonplant care supplied for ${row.id}`);
    return { id: row.id, slug: row.slug, sku: row.sku, updatedAt, old, next, status: row.apply_status };
  });
  if (master.filter(row => row.apply_status !== "HOLD_IDENTITY").some(row => !ready.some(r => r.id === row.id))) throw new Error("A ready product is missing");
  return { ready: prepared, held };
}

type Product = Values & { id: string; slug: string; sku: string; updatedAt: Date };
export function compareRow(row: PreparedRow, current: Product | null) {
  if (!current) return { status: "conflict" as const, reasons: ["missing product"] };
  const reasons: string[] = [];
  if (current.slug !== row.slug || current.sku !== row.sku) reasons.push("identity mismatch");
  if (CONTENT_FIELDS.every(key => current[key] === row.next[key]) && !reasons.length) return { status: "already-applied" as const, reasons: [] };
  if (current.updatedAt.getTime() !== row.updatedAt.getTime()) reasons.push("updatedAt differs");
  for (const key of CONTENT_FIELDS) if (current[key] !== row.old[key]) reasons.push(`${key} differs`);
  return { status: reasons.length ? "conflict" as const : "ready" as const, reasons };
}
