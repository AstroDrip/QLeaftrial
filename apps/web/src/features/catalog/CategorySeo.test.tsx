import { cleanup, render, waitFor } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Providers } from "../../app/providers";
import { CatalogPage } from "./CatalogPage";
import { productApi } from "./product-api";
import { categorySeoDecision, type CategorySeoState } from "../../../../api/src/lib/category-seo";
import { renderPageShell } from "../../../../api/src/modules/seo/page-metadata";
import shell from "../../../index.html?raw";

vi.mock("./product-api", () => ({ productApi: { list: vi.fn(), filters: vi.fn(), categorySeo: vi.fn(), detail: vi.fn() } }));
vi.mock("./catalogue-client", () => ({
  useCatalogue: () => ({ data: undefined, isFetching: false, refetch: vi.fn() }),
  categoryCounts: () => [],
}));

function head(root: Document = document) {
  const canonical = root.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;
  const robots = root.head.querySelector<HTMLMetaElement>('meta[name="robots"]')?.content;
  return { canonical, robots };
}

afterEach(() => {
  cleanup();
  window.history.replaceState({}, "", "/");
  localStorage.clear();
  document.head.innerHTML = "";
  vi.resetAllMocks();
});

describe("category server and browser metadata", () => {
  const cases: Array<{ state: CategorySeoState; slug: string; lang: "en" | "ar"; canonical: string; robots: string }> = [
    { state: { kind: "populated", count: 2 }, slug: "trees", lang: "en", canonical: "/shop?category=trees", robots: "index, follow" },
    { state: { kind: "empty" }, slug: "trees", lang: "ar", canonical: "/shop?category=trees&lang=ar", robots: "noindex, follow" },
    { state: { kind: "inactive" }, slug: "trees", lang: "en", canonical: "/shop?category=trees", robots: "noindex, follow" },
    { state: { kind: "invalid" }, slug: "unknown", lang: "ar", canonical: "/shop?lang=ar", robots: "noindex, follow" },
  ];

  it.each(cases)("matches initial and client head for $state.kind in $lang", async ({ state, slug, lang, canonical, robots }) => {
    const route = "/shop?category=" + slug + "&utm_source=test" + (lang === "ar" ? "&lang=ar" : "");
    const decision = categorySeoDecision({ category: slug, state, page: 1, invalidPage: false, filtered: false });
    const html = renderPageShell(shell, { title: "Shop", description: "Shop", language: lang, translated: true, ...decision }, route);
    const initial = new DOMParser().parseFromString(html, "text/html");
    expect(head(initial)).toEqual({ canonical: "https://qleaves.qa" + canonical, robots });
    document.head.innerHTML = initial.head.innerHTML;
    window.history.replaceState({}, "", route);
    vi.mocked(productApi.categorySeo).mockResolvedValue(state);
    vi.mocked(productApi.list).mockResolvedValue({ items: [], page: 1, pageSize: 24, totalItems: state.kind === "populated" ? state.count : 0, totalPages: 1 });
    vi.mocked(productApi.filters).mockResolvedValue({ categories: [], lights: [] });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<Providers client={client}><MemoryRouter initialEntries={[route]}><CatalogPage /></MemoryRouter></Providers>);
    await waitFor(() => expect(productApi.categorySeo).toHaveBeenCalled());
    await waitFor(() => expect(document.head.querySelector('meta[name="qleaves-server-route"]')).toBeNull());
    expect(head()).toEqual(head(initial));
    expect(new URL(head().canonical!).hostname).toBe("qleaves.qa");
  });

  it("retains authoritative initial metadata when the category request fails", async () => {
    const route = "/shop?category=trees&lang=ar";
    const html = renderPageShell(shell, { title: "Trees", description: "Trees", language: "ar", translated: true, path: "/shop?category=trees", noIndex: true }, route);
    const initial = new DOMParser().parseFromString(html, "text/html");
    document.head.innerHTML = initial.head.innerHTML;
    window.history.replaceState({}, "", route);
    vi.mocked(productApi.categorySeo).mockRejectedValue(new Error("timeout"));
    vi.mocked(productApi.list).mockRejectedValue(new Error("offline"));
    vi.mocked(productApi.filters).mockRejectedValue(new Error("offline"));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<Providers client={client}><MemoryRouter initialEntries={[route]}><CatalogPage /></MemoryRouter></Providers>);
    await waitFor(() => expect(client.getQueryState(["category-seo", "trees"])?.status).toBe("error"));
    expect(head()).toEqual(head(initial));
  });

  it("does not noindex a category on a failed request after client navigation", async () => {
    vi.mocked(productApi.categorySeo).mockRejectedValue(new Error("timeout"));
    vi.mocked(productApi.list).mockRejectedValue(new Error("offline"));
    vi.mocked(productApi.filters).mockRejectedValue(new Error("offline"));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<Providers client={client}><MemoryRouter initialEntries={["/shop?category=trees"]}><CatalogPage /></MemoryRouter></Providers>);
    await waitFor(() => expect(client.getQueryState(["category-seo", "trees"])?.status).toBe("error"));
    expect(head()).toEqual({ canonical: "https://qleaves.qa/shop?category=trees", robots: "index, follow" });
  });
});
