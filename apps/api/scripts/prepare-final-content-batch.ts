// Read-only planning from the two supplied V2 CSVs and a private, scoped current-data snapshot.
// This script never connects to or writes to a database.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { CONTENT_FIELDS, parseCsv } from "../src/lib/prepared-content.js";

const arg = (name: string) => process.argv.find(v => v.startsWith(`--${name}=`))?.slice(name.length + 3);
const masterPath = arg("master"), deferredPath = arg("deferred"), snapshotPath = arg("snapshot"), outputPath = arg("out");
if (!masterPath || !deferredPath || !snapshotPath || !outputPath) throw new Error("Supply --master, --deferred, --snapshot and --out");
const master = parseCsv(readFileSync(resolve(masterPath), "utf8")), deferred = parseCsv(readFileSync(resolve(deferredPath), "utf8"));
const snapshot = JSON.parse(readFileSync(resolve(snapshotPath), "utf8"));
const held = new Set(["aglaonema-glossy-green", "calathea-network", "fan-leaf-palm", "pencil-cactus", "peperomia-small-leaf", "begonia-red-leaf"]);
const extras = new Set(["aglaonema-red", "dieffenbachia", "dieffenbachia-tropic", "dieffenbachia-pale", "dieffenbachia-upright", "diffenbachia-maroba"]);
if (master.length !== 193 || deferred.length !== 26 || !Array.isArray(snapshot.items) || snapshot.items.length !== 26) throw new Error("Unexpected input counts");
const byId = new Map(master.map(r => [r.id, r])), actual = new Map<string, any>(snapshot.items.map((p: any) => [p.id, p]));
const selected = deferred.filter(r => !held.has(r.slug));
if (selected.length !== 20 || new Set(deferred.map(r => r.id)).size !== 26 || held.size !== 6 || [...held].some(slug => !deferred.some(r => r.slug === slug))) throw new Error("Deferred selection mismatch");
const selectedRows = [...selected, ...master.filter(r => extras.has(r.slug))];
if (selectedRows.length !== 26 || new Set(selectedRows.map(r => r.id)).size !== 26) throw new Error("Product selection mismatch");
const names: Record<string, string> = {
  "owner-aglonima-creta-25bf70": "Aglaonema Creta", "aglaonema-red": "Aglaonema Red", "owner-chamodra-palm-052efc": "Chamaedorea Palm",
  "owner-ehretta-ball-076039": "Ehretia (Ball Shape)", "owner-ehretta-cone-shape-41e817": "Ehretia (Cone Shape)", "owner-howaritha-06857b": "Haworthia",
  "owner-jasmine-grandiflora-d1c6d6": "Jasmine Grandiflora", "owner-jasmine-nithidum-412f34": "Jasmine Nitidum",
  "owner-nephrocephis-hanging-014818": "Nephrolepis (Hanging)", "owner-scindapus-hanging-3a29cd": "Scindapsus (Hanging)",
  "owner-begonia-radicans-5b0667": "Begonia Radicans", "owner-blue-bell-71a8f8": "Blue Bell", "owner-kinar-sidra-tree-493d84": "Kinar Sidra Tree",
  "owner-tecomaria-capensis-yellow-bd4432": "Tecomaria Capensis Yellow", "diffenbachia-maroba": "Dieffenbachia Maroba",
};
const scientific: Record<string, string> = { "owner-jasmine-grandiflora-d1c6d6": "Jasminum grandiflorum", "owner-jasmine-nithidum-412f34": "Jasminum laurifolium var. laurifolium", "philodendron-green-congo": "Philodendron 'Congo'", "owner-howaritha-06857b": "Haworthia", "owner-nephrocephis-hanging-014818": "Nephrolepis", "owner-scindapus-hanging-3a29cd": "Scindapsus", "owner-tecomaria-capensis-yellow-bd4432": "Tecomaria capensis", "diffenbachia-maroba": "Dieffenbachia 'Maroba'" };
const issues: object[] = [], entries: object[] = [];
for (const row of selectedRows) {
  const reference = byId.get(row.id), p = actual.get(row.id);
  if (!reference || !p || p.slug !== row.slug || p.sku !== row.sku || p.name !== reference.name || (p.scientificName ?? "") !== reference.scientificName) { issues.push({ id: row.id, slug: row.slug, reason: "Identity, name or scientific field differs from reference" }); continue; }
  if (row.apply_status === "HOLD_IDENTITY" && ["slug", "sku", "apply_status", "accepted_baselines_json", "full_proposed_content_json"].some(key => row[key] !== reference[key])) throw new Error(`Deferred/master disagreement for ${row.id}`);
  const expected = row.apply_status === "HOLD_IDENTITY" ? JSON.parse(row.accepted_baselines_json) : [JSON.parse(reference.new_fields_json)];
  if (!expected.some((base: any) => CONTENT_FIELDS.every(k => p[k] === base[k]))) { issues.push({ id: row.id, slug: row.slug, reason: "No complete content baseline matches" }); continue; }
  if ((row.slug.startsWith("owner-ehretta-") && p.categories[0]?.category.slug !== "trees") || (row.slug.startsWith("dieffenbachia") || row.slug === "diffenbachia-maroba") && p.categories[0]?.category.slug !== "indoor-premium") { issues.push({ id: row.id, slug: row.slug, reason: "Expected category differs" }); continue; }
  const changes: Record<string, unknown> = {};
  if (row.apply_status === "HOLD_IDENTITY") {
    const proposed = JSON.parse(row.full_proposed_content_json);
    for (const field of CONTENT_FIELDS) {
      // Orchid care depends on type; keep its existing care until it can be verified.
      if (row.slug === "orchid" && field !== "description" && field !== "descriptionAr") continue;
      if (proposed[field] !== null && proposed[field] !== undefined && proposed[field] !== p[field]) changes[field] = proposed[field];
    }
  }
  const renamed = names[row.slug];
  if (renamed && p.name !== renamed) {
    changes.name = renamed;
    const aliases = p.searchAliases ?? "";
    if (!aliases.split(/[,\n]/).some((value: string) => value.trim().toLowerCase() === p.name.toLowerCase())) changes.searchAliases = aliases ? `${aliases}, ${p.name}` : p.name;
  }
  if (scientific[row.slug] && p.scientificName !== scientific[row.slug]) changes.scientificName = scientific[row.slug];
  // Candidate codes may be historical identity evidence, not just duplicate flags; keep them until their meaning is verified.
  const media = (p.media ?? []).flatMap((item: any) => {
    const next = row.slug === "philodendron-green-congo" ? item.altText.replaceAll("Philodendron 'Imperial Green'", "Philodendron 'Congo'") : row.slug === "diffenbachia-maroba" ? item.altText.replace(/diffenbachia/ig, "Dieffenbachia") : item.altText;
    return next === item.altText ? [] : [{ id: item.id, updatedAt: item.updatedAt, old: item.altText, next }];
  });
  const category = p.categories[0]; let categoryChanges: Record<string, unknown> = {};
  if (row.slug === "diffenbachia-maroba") {
    const standard = snapshot.items.find((item: any) => item.slug === "dieffenbachia")?.categories[0];
    if (!standard || !category || standard.category.slug !== "indoor-premium" || category.ownerPriority !== standard.ownerPriority || standard.sortOrder < 2) { issues.push({ id: row.id, slug: row.slug, reason: "Cannot safely place Maroba ahead of standard without reordering others" }); continue; }
    if (category.sortOrder >= standard.sortOrder) categoryChanges.sortOrder = standard.sortOrder - 1;
  }
  entries.push({ id: p.id, slug: p.slug, sku: p.sku, expected: { updatedAt: p.updatedAt, name: p.name, scientificName: p.scientificName, searchAliases: p.searchAliases, reviewNote: p.reviewNote, needsReview: p.needsReview, ...Object.fromEntries(CONTENT_FIELDS.map(k => [k, p[k]])) }, changes, category: Object.keys(categoryChanges).length ? { expected: category, changes: categoryChanges } : null, media, skippedFields: row.slug === "orchid" ? ["species-dependent care pending type confirmation"] : [] });
}
writeFileSync(resolve(outputPath), JSON.stringify({ format: "qleaves-final-content-proposal-v1", entries, issues, deferred: [...held], note: "Review only. This proposal has not been applied." }, null, 2), { encoding: "utf8", flag: "wx", mode: 0o600 });
console.log(JSON.stringify({ eligibleHeldProducts: 20, relatedNameOrOrderRecords: 6, proposals: entries.length, conflicts: issues, deferred: [...held], output: resolve(outputPath) }, null, 2));
