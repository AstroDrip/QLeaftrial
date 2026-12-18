import { canonicalCategory } from "./shop-categories.js";

export type CategorySeoState =
  | { kind: "populated"; count: number }
  | { kind: "empty" | "inactive" | "invalid" | "unavailable" };

export function categorySeoDecision(input: {
  category?: string;
  state?: CategorySeoState;
  page: number;
  totalItems?: number;
  invalidPage: boolean;
  filtered: boolean;
}): { path: string; noIndex: boolean } {
  const { category, state, page, totalItems, invalidPage, filtered } = input;
  const invalid = Boolean(category && state?.kind === "invalid");
  const query = new URLSearchParams();
  if (category && !invalid) query.set("category", canonicalCategory(category));
  if (!invalid && page > 1 && Number.isSafeInteger(page)) query.set("page", String(page));
  const count = category ? state?.kind === "populated" ? state.count : undefined : totalItems;
  const outOfRange = page > 1 && count !== undefined && page > Math.ceil(count / 24);
  const excluded = Boolean(category && state && ["empty", "inactive", "invalid"].includes(state.kind));
  return { path: query.size ? "/shop?" + query : "/shop", noIndex: excluded || invalidPage || filtered || outOfRange };
}
