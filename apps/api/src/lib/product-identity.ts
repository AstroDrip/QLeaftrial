import { randomUUID } from "node:crypto";

export function capitalizeProductName(name: string): string {
  return name.trim().replace(/^[a-z]/, letter => letter.toUpperCase());
}

/** New identifiers are stable after creation, including when the display name changes. */
export function newProductIdentity(name: string) {
  const id = randomUUID().replace(/-/g, "");
  const base = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80).replace(/-$/, "") || "plant";
  return { slug: `${base}-${id}`, sku: `QL-${id.toUpperCase()}` };
}
