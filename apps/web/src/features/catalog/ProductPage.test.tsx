import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCartStore } from "../cart/cart-store";
import { productApi } from "./product-api";
import { ProductPage } from "./ProductPage";

vi.mock("./product-api", () => ({
  productApi: {
    detail: vi.fn(),
    list: vi.fn(),
    filters: vi.fn(),
  },
}));

describe("ProductPage cart action", () => {
  afterEach(cleanup);
  beforeEach(() => {
    document.head.querySelectorAll("[data-qleaves-seo]").forEach((node) => node.remove());
    useCartStore.setState({ items: [] });
    vi.mocked(productApi.list).mockResolvedValue({
      items: [],
      totalItems: 0,
      page: 1,
      pageSize: 24,
      totalPages: 0,
    });
    vi.mocked(productApi.detail).mockResolvedValue({
      id: "plant-1",
      slug: "house-plant",
      name: "House Plant",
      description: "Glossy foliage.",
      category: "Indoor",
      light: "Bright indirect",
      priceQar: 180,
      scientificName: "Ficus lyrata",
      image: { url: "/house.jpg", altText: "House plant" },
      media: [{ url: "/house.jpg", altText: "House plant" }],
    });
  });

  it("adds the displayed product to the persisted cart", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/plants/house-plant"]}>
          <Routes>
            <Route path="/plants/:slug" element={<ProductPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await userEvent.click(
      await screen.findByRole("button", { name: /add house plant to cart/i }),
    );

    expect(useCartStore.getState().items[0]).toEqual(
      expect.objectContaining({ id: "plant-1", quantity: 1 }),
    );
  });

  it("publishes live Product and Offer structured data without inventing stock status", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(["storefront-settings"], { orderingEnabled: true });
    render(<QueryClientProvider client={client}><MemoryRouter initialEntries={["/plants/house-plant"]}><Routes><Route path="/plants/:slug" element={<ProductPage />} /></Routes></MemoryRouter></QueryClientProvider>);
    await screen.findByRole("heading", { name: "House Plant" });
    await waitFor(() => expect(document.head.querySelector('script[data-qleaves-seo][type="application/ld+json"]')).toBeInTheDocument());
    const jsonLd = document.head.querySelector('script[data-qleaves-seo][type="application/ld+json"]')?.textContent ?? "";
    expect(jsonLd).toContain('"@type":"Product"');
    expect(jsonLd).toContain('"priceCurrency":"QAR"');
    expect(jsonLd).toContain('"price":180');
    expect(jsonLd).not.toContain('"availability"');
    expect(jsonLd).not.toContain('"aggregateRating"');
    expect(jsonLd).toContain('"@type":"BreadcrumbList"');
    expect(jsonLd).toContain('"additionalProperty"');
    expect(jsonLd).toContain('"value":"Ficus lyrata"');
    expect(screen.getByText("Ficus lyrata")).toBeInTheDocument();
    expect(document.head.querySelector('meta[property="og:type"]')).toHaveAttribute("content", "product");
    expect(document.title).toBe("House Plant in Qatar | QLeaves");
    expect(document.head.querySelector('link[rel="canonical"]')).toHaveAttribute(
      "href",
      "https://qleaves.qa/plants/house-plant",
    );
  });

  it("hides ordering details and Offer data when ordering is disabled", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(["storefront-settings"], { orderingEnabled: false });
    render(<QueryClientProvider client={client}><MemoryRouter initialEntries={["/plants/house-plant"]}><Routes><Route path="/plants/:slug" element={<ProductPage />} /></Routes></MemoryRouter></QueryClientProvider>);

    await screen.findByRole("heading", { name: "House Plant" });
    expect(screen.queryByTestId("product-price")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /add house plant to cart/i })).not.toBeInTheDocument();
    await waitFor(() => expect(document.head.querySelector('script[data-qleaves-seo][type="application/ld+json"]')).toBeInTheDocument());
    expect(document.head.querySelector('script[data-qleaves-seo][type="application/ld+json"]')?.textContent).not.toContain('"@type":"Offer"');
  });

  it("replaces a failed product photo with the local plant fallback", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter initialEntries={["/plants/house-plant"]}><Routes><Route path="/plants/:slug" element={<ProductPage />} /></Routes></MemoryRouter></QueryClientProvider>);

    const image = await screen.findByRole("img", { name: "House plant" });
    fireEvent.error(image);

    expect(image).toHaveAttribute("src", "/images/hero/leaf-1.svg");
  });

  it("renders the bilingual placeholder rather than an unrelated image when product media is absent", async () => {
    vi.mocked(productApi.detail).mockResolvedValue({
      id: "plant-1",
      slug: "house-plant",
      name: "House Plant",
      description: "Glossy foliage.",
      category: "Indoor",
      light: "Bright indirect",
      priceQar: 180,
      image: null,
      media: [],
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter initialEntries={["/plants/house-plant"]}><Routes><Route path="/plants/:slug" element={<ProductPage />} /></Routes></MemoryRouter></QueryClientProvider>);

    const placeholder = await screen.findByRole("img", { name: /photo coming soon/i });
    expect(placeholder).toHaveTextContent("Photo coming soon");
    expect(placeholder).toHaveTextContent("الصورة قريبًا");
    expect(placeholder).not.toHaveAttribute("src");
    expect(screen.queryByRole("img", { name: "House Plant" })).not.toBeInTheDocument();
  });
});
