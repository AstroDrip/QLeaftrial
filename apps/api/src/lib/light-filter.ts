// Stable filter buckets, independent of full plant-care sentences. Shared by API and saved catalogue.
const fold = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");
export const LOWER_LIGHT = "Low to bright indirect";
const labels: Record<string, string> = {
  [LOWER_LIGHT]: "إضاءة منخفضة إلى ساطعة غير مباشرة",
  "Bright indirect": "إضاءة ساطعة غير مباشرة",
  "Gentle light": "إضاءة لطيفة",
  "Medium indirect": "إضاءة متوسطة غير مباشرة",
  "Direct sun": "شمس مباشرة",
  "Partial shade": "ظل جزئي",
  "Other light needs": "احتياجات إضاءة أخرى",
};
export function lightKey(value: string): string {
  // Look at the leading recommendation, not later warnings such as “avoid direct sun”.
  const text = fold(value);
  const primary = text.split(/[.;]/, 1)[0].split(/\b(?:avoid|protect|keep away|but|rather than|not direct)\b/, 1)[0];
  if (/^(low(?: light)?(?: to|–|-) (?:bright|medium|moderate) indirect|low light(?:[.,; ]|$)|low indirect)/.test(primary)) return LOWER_LIGHT;
  if (/^(?:bright|strong|very bright) (?:filtered|indirect|diffused)/.test(primary)) return "Bright indirect";
  if (/^(?:bright )?(?:gentle|soft|morning|dappled) (?:light|sun|sunlight)/.test(primary)) return "Gentle light";
  if (/^(?:medium|moderate) (?:indirect|light)/.test(primary)) return "Medium indirect";
  if (/^(?:direct sun(?:light)?|full sun|sunny|very bright light with (?:several hours of )?direct sun)(?:[.,; ]|$)/.test(primary)) return "Direct sun";
  if (/^(?:partial shade|part shade|light shade|semi-shade)(?:[.,; ]|$)/.test(primary)) return "Partial shade";
  // Existing stable query keys must round-trip.
  const key = Object.keys(labels).find(key => fold(key) === text);
  return key ?? "Other light needs";
}
export function matchesLight(value: string | null | undefined, query: string): boolean {
  if (!value?.trim()) return false;
  // Preserve old deep links containing a full care sentence without grouping unrelated unknowns.
  if (fold(value) === fold(query)) return true;
  const target = lightKey(query);
  return (target !== "Other light needs" || fold(query) === fold(target)) && lightKey(value) === target;
}
export function lightOptions(products: readonly { light: string | null; lightAr?: string | null }[]) {
  const keys = new Set<string>();
  for (const product of products) if (product.light?.trim()) keys.add(lightKey(product.light));
  const lights = Object.keys(labels).filter(key => keys.has(key));
  return { lights, lightLabels: Object.fromEntries(lights.map(key => [key, labels[key]])) };
}
