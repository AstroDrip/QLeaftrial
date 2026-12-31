import { SITE_URL } from "./public-language.js";

export const qleavesStructuredData = [
  { "@context": "https://schema.org", "@type": "Organization", "@id": `${SITE_URL}/#organization`, name: "QLeaves", url: SITE_URL, logo: `${SITE_URL}/brand/qleaves-logo-life-in-every-leaf.svg`, foundingDate: "2018", sameAs: ["https://www.instagram.com/qleaves.qa"], telephone: "+97477551056", areaServed: { "@type": "Country", name: "Qatar" } },
  { "@context": "https://schema.org", "@type": "WebSite", "@id": `${SITE_URL}/#website`, name: "QLeaves", url: SITE_URL, publisher: { "@id": `${SITE_URL}/#organization` } },
];

export function schemaGraph(values: unknown[]): unknown[] {
  const entities = new Map<string, Record<string, unknown>>();
  for (const value of [...qleavesStructuredData, ...values]) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const entity = value as Record<string, unknown>;
    const id = typeof entity["@id"] === "string" ? entity["@id"] as string : undefined;
    const key = id ?? `${String(entity["@type"] ?? "entity")}:${entities.size}`;
    const existing = entities.get(key);
    entities.set(key, existing ? { ...existing, ...entity } : entity);
  }
  return [...entities.values()];
}

export function serializeSchemaGraph(values: unknown[]): string {
  return JSON.stringify(schemaGraph(values)).replace(/</g, "\\u003c");
}
