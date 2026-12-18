import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "../../app/providers";
import { ApiClientError } from "../../lib/api-error";
import { ProductPage } from "./ProductPage";
import { productApi } from "./product-api";
import { reviewApi } from "../reviews/review-api";
import type { ProductDetail } from "./product-types";
import { renderPageShell } from "../../../../api/src/modules/seo/page-metadata";
import shell from "../../../index.html?raw";

vi.mock("./product-api", () => ({ productApi: { detail: vi.fn(), list: vi.fn(), filters: vi.fn(), categorySeo: vi.fn() } }));
vi.mock("./catalogue-client", () => ({ useCatalogue: () => ({ data: undefined, isFetching: false, refetch: vi.fn() }) }));
vi.mock("../reviews/review-api", () => ({ reviewApi: { product: vi.fn() } }));

function plant(slug: string): ProductDetail {
  return { id: slug, slug, name: slug === "plant-a" ? "Plant Alpha" : "Plant Beta", description: "Plant description",
    category: "indoor-premium", light: null, priceQar: 100, image: { url: "/" + slug + ".jpg", altText: slug },
    media: [{ url: "/" + slug + ".jpg", altText: slug }] };
}
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(<Providers client={client}><MemoryRouter initialEntries={["/plants/plant-a"]}>
    <Link to="/plants/plant-b">Go B</Link><Link to="/plants/plant-a">Go A</Link>
    <Routes><Route path="/plants/:slug" element={<ProductPage />} /></Routes>
  </MemoryRouter></Providers>);
}
function head() {
  return {
    title: document.title,
    canonical: document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href,
    og: document.head.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.content,
    image: document.head.querySelector<HTMLMetaElement>('meta[property="og:image"]')?.content,
    robots: document.head.querySelector<HTMLMetaElement>('meta[name="robots"]')?.content,
    graph: document.head.querySelector('script[data-qleaves-seo]')?.textContent ?? "",
  };
}
beforeEach(() => {
  document.head.innerHTML = "";
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ orderingEnabled: true }) }));
  vi.mocked(productApi.list).mockResolvedValue({ items: [], page: 1, pageSize: 24, totalItems: 0, totalPages: 0 });
  vi.mocked(reviewApi.product).mockResolvedValue({ items: [], summary: { averageRating: 0, reviewCount: 0, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } } });
});
afterEach(async () => {
  cleanup(); await Promise.resolve();
  document.head.innerHTML = "";
  window.history.replaceState({}, "", "/");
  vi.unstubAllGlobals(); vi.resetAllMocks();
});

describe("product metadata navigation", () => {
  it("clears the previous product during loading and errors, then restores it on return", async () => {
    const b = deferred<ProductDetail>();
    vi.mocked(productApi.detail).mockImplementation(slug => slug.startsWith("plant-a") ? Promise.resolve(plant("plant-a")) : b.promise);
    const view = mount();
    await waitFor(() => expect(head().title).toContain("Plant Alpha"));
    fireEvent.click(screen.getByText("Go B"));
    await waitFor(() => expect(head().canonical).toBe("https://qleaves.qa/plants/plant-b"));
    expect(head().title).not.toContain("Plant Alpha");
    expect(head().graph).not.toContain('"@type":"Product"');
    expect(head().graph).toContain('"@type":"Organization"');
    expect(head().graph).toContain('"@type":"WebSite"');
    expect(head().og).toBe("https://qleaves.qa/plants/plant-b");
    expect(head().image).not.toContain("plant-a");
    b.reject(new Error("offline"));
    await screen.findByTestId("product-error");
    await waitFor(() => expect(head().title).toContain("temporarily unavailable"));
    expect(head().robots).toBe("index, follow");
    fireEvent.click(screen.getByText("Go A"));
    await waitFor(() => expect(head().title).toContain("Plant Alpha"));
    view.unmount(); await Promise.resolve();
    expect(head().graph).not.toContain('"@type":"Product"');
    expect(head().graph).toContain('"@type":"Organization"');
  });

  it("ignores late responses and distinguishes a confirmed 404", async () => {
    const a = deferred<ProductDetail>(), b = deferred<ProductDetail>();
    vi.mocked(productApi.detail).mockImplementation(slug => slug.startsWith("plant-a") ? a.promise : b.promise);
    mount();
    await waitFor(() => expect(productApi.detail).toHaveBeenCalled());
    fireEvent.click(screen.getByText("Go B"));
    b.reject(new ApiClientError("Not found", "PRODUCT_NOT_FOUND", undefined, 404));
    await screen.findByTestId("product-not-found");
    await waitFor(() => expect(head().robots).toBe("noindex, follow"));
    a.resolve(plant("plant-a")); await Promise.resolve();
    expect(head().canonical).toBe("https://qleaves.qa/plants/plant-b");
    expect(head().graph).not.toContain('"@type":"Product"');
  });

  it("preserves matching server metadata while a direct product request loads", async () => {
    const route = "/plants/plant-a";
    const html = renderPageShell(shell, { title: "Plant Alpha", description: "Plant description", path: route,
      language: "en", translated: true, type: "product", structuredData: [{ "@type": "Product", name: "Plant Alpha" }] }, route);
    document.head.innerHTML = new DOMParser().parseFromString(html, "text/html").head.innerHTML;
    window.history.replaceState({}, "", route);
    const a = deferred<ProductDetail>();
    vi.mocked(productApi.detail).mockReturnValue(a.promise);
    mount();
    await screen.findByTestId("product-loading");
    expect(head().title).toContain("Plant Alpha");
    expect(head().graph).toContain('"@type":"Product"');
    a.resolve(plant("plant-a"));
    await waitFor(() => expect(document.head.querySelector('meta[name="qleaves-server-route"]')).toBeNull());
  });

  it("rejects a response for the wrong slug", async () => {
    vi.mocked(productApi.detail).mockResolvedValue(plant("plant-b"));
    mount();
    await screen.findByTestId("product-error");
    expect(head().canonical).toBe("https://qleaves.qa/plants/plant-a");
    expect(head().graph).not.toContain('"@type":"Product"');
  });
});
