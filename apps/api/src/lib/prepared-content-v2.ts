import { CONTENT_FIELDS, parseCsv } from "./prepared-content.js";

type Field = typeof CONTENT_FIELDS[number];
type Values = Record<Field, string | null> & { description: string };
export type V2Row = { id: string; slug: string; sku: string; baselines: Values[]; next: Partial<Values>; allowed: Field[] };
const equal = (a: Record<string, unknown>, b: Record<string, unknown>, keys: readonly string[]) => keys.every(key => a[key] === b[key]);
function parseFields(raw: string, keys: readonly string[]): Record<string, string | null> {
  const value = JSON.parse(raw);
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== keys.length || keys.some(k => !Object.hasOwn(value, k)) || keys.some(k => value[k] !== null && typeof value[k] !== "string")) throw new Error("Invalid content field object");
  return value;
}
export function prepareV2(masterText: string, readyText: string, deferredText: string) {
  const master = parseCsv(masterText), ready = parseCsv(readyText), deferred = parseCsv(deferredText);
  const unique = (rows: Record<string, string>[]) => new Set(rows.map(r => r.id)).size === rows.length && rows.every(r => r.id && r.slug && r.sku);
  if (master.length !== 193 || ready.length !== 167 || deferred.length !== 26 || ![master, ready, deferred].every(unique)) throw new Error("Invalid product counts or duplicate IDs");
  const reference = new Map(master.map(row => [row.id, row]));
  const holds = master.filter(row => row.apply_status === "HOLD_IDENTITY");
  if (holds.length !== 26 || deferred.some(row => reference.get(row.id)?.apply_status !== "HOLD_IDENTITY") || holds.some(row => !deferred.some(d => d.id === row.id))) throw new Error("Deferred membership mismatch");
  const rows: V2Row[] = ready.map(row => {
    const ref = reference.get(row.id);
    if (!ref || !["READY_AFTER_APPROVAL", "READY_DESCRIPTION_ONLY"].includes(row.apply_status)) throw new Error(`Ineligible product ${row.id}`);
    for (const key of ["slug", "sku", "apply_status", "new_fields_json", "accepted_baselines_json", "allowed_write_fields_json"]) if (row[key] !== ref[key]) throw new Error(`Reference mismatch ${row.id}: ${key}`);
    const allowed: Field[] = JSON.parse(row.allowed_write_fields_json);
    const expected = row.apply_status === "READY_DESCRIPTION_ONLY" ? ["description", "descriptionAr"] : [...CONTENT_FIELDS];
    if (!Array.isArray(allowed) || allowed.length !== expected.length || new Set(allowed).size !== allowed.length || expected.some(k => !allowed.includes(k as Field))) throw new Error(`Invalid allowed fields ${row.id}`);
    const next = parseFields(row.new_fields_json, allowed) as Partial<Values>;
    const input = JSON.parse(row.accepted_baselines_json);
    if (!Array.isArray(input) || !input.length) throw new Error(`Missing baselines ${row.id}`);
    const baselines = input.map(value => parseFields(JSON.stringify(value), CONTENT_FIELDS) as Values);
    return { id: row.id, slug: row.slug, sku: row.sku, allowed, next, baselines };
  });
  if (master.filter(row => row.apply_status !== "HOLD_IDENTITY").some(row => !ready.some(r => r.id === row.id))) throw new Error("Ready membership mismatch");
  return { rows, deferred: holds.map(row => ({ id: row.id, slug: row.slug })) };
}
export function classifyV2(row: V2Row, current: (Values & { id: string; slug: string; sku: string; updatedAt: Date }) | null) {
  if (!current || current.id !== row.id || current.slug !== row.slug || current.sku !== row.sku) return { status: "conflict" as const, reason: "missing product or identity mismatch" };
  if (equal(current, row.next, row.allowed)) return { status: "already-applied" as const, reason: "target fields already match" };
  if (!row.baselines.some(baseline => equal(current, baseline, CONTENT_FIELDS))) return { status: "conflict" as const, reason: "no complete accepted baseline matches" };
  return { status: "ready" as const, reason: "complete accepted baseline matches" };
}
