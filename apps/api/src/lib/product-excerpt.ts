/** A bounded excerpt of owner-provided text, shared by listings and homepage bootstrap. */
export function productExcerpt(value: string | null | undefined): string {
  const text = value?.replace(/\s+/g, " ").trim() ?? "";
  if (text.length <= 220) return text;
  const prefix = text.slice(0, 220);
  const space = prefix.lastIndexOf(" ");
  return prefix.slice(0, space > 140 ? space : 220).trimEnd() + "…";
}
