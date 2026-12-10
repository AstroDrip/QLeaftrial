// Filter keys are independent of the descriptive care text shown on product pages.
const fold = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");
export const LOWER_LIGHT = "Low to bright indirect";
const labels: Record<string, string> = {
  [LOWER_LIGHT]: "إضاءة منخفضة إلى ساطعة غير مباشرة",
  "Bright indirect": "إضاءة ساطعة غير مباشرة",
  "Direct sun": "شمس مباشرة",
  "Partial shade": "ظل جزئي",
};
export function lightKey(value: string): string {
  const text = fold(value);
  if (/^(low(?: light)?(?: to|–|-) (?:bright|medium|moderate) indirect|low light(?:[.,; ]|$))/.test(text)) return LOWER_LIGHT;
  if (/^bright indirect(?:[.,; ]|$)/.test(text)) return "Bright indirect";
  if (/^(?:direct sun(?:light)?|full sun)(?:[.,; ]|$)/.test(text)) return "Direct sun";
  if (/^partial shade(?:[.,; ]|$)/.test(text)) return "Partial shade";
  return value.trim();
}
export function matchesLight(value: string | null | undefined, query: string): boolean {
  return Boolean(value?.trim() && (fold(value) === fold(query) || fold(lightKey(value)) === fold(lightKey(query))));
}
export function lightOptions(products: readonly { light: string | null; lightAr?: string | null }[]) {
  const keys = new Set<string>();
  const lightLabels: Record<string, string> = {};
  for (const product of products) {
    if (!product.light?.trim()) continue;
    const key = lightKey(product.light);
    keys.add(key);
    const translated = key === product.light.trim() ? product.lightAr?.trim() || labels[key] : labels[key];
    if (translated) lightLabels[key] = translated;
  }
  return { lights: [...keys].sort(), lightLabels };
}
