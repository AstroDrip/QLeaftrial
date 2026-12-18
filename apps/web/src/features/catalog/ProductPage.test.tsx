import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCartStore } from "../cart/cart-store";
import { productApi } from "./product-api";
import { reviewApi } from "../reviews/review-api";
import { ProductPage } from "./ProductPage";

vi.mock("./product-api", () => ({
  productApi: {
    detail: vi.fn(),
    list: vi.fn(),
    filters: vi.fn(),
  },
}));
vi.mock("../reviews/review-api", () => ({ reviewApi: { list: vi.fn(), product: vi.fn(), inspectInvitation: vi.fn(), submitInvitation: vi.fn() } }));

describe("ProductPage cart action", () => {
  afterEach(cleanup);
  beforeEach(() => {
    vi.mocked(reviewApi.product).mockResolvedValue({ summary: { averageRating: 0, reviewCount: 0, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } }, items: [] });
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

  it("shows real product rating data in the page and Product JSON-LD", async () => {
    vi.mocked(reviewApi.product).mockResolvedValue({
      summary: { averageRating: 4.67, reviewCount: 3, distribution: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 2 } },
      items: [
        { id: "r1", customerName: "Customer One", body: "Arrived healthy and looks beautiful.", rating: 5, imageUrl: null, reviewedAt: "2026-11-01", verifiedPurchase: true },
        { id: "r2", customerName: "Customer Two", body: "Good plant and careful delivery.", rating: 4, imageUrl: null, reviewedAt: "2026-11-02", verifiedPurchase: false },
        { id: "r3", customerName: "Customer Three", body: "Very happy with this lovely plant.", rating: 5, imageUrl: null, reviewedAt: "2026-11-03", verifiedPurchase: true },
      ],
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter initialEntries={["/plants/house-plant"]}><Routes><Route path="/plants/:slug" element={<ProductPage />} /></Routes></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByRole("heading", { name: /what customers say about this plant/i })).toBeInTheDocument();
    expect(await screen.findByText("4.7")).toBeInTheDocument();
    expect(await screen.findByText("3 reviews")).toBeInTheDocument();
    const json = JSON.parse(document.head.querySelector('script[data-qleaves-seo][type="application/ld+json"]')!.textContent!);
    const product = json["@graph"]?.find((item: { [key: string]: unknown }) => item["@type"] === "Product") ?? (Array.isArray(json) ? json.find((item: { [key: string]: unknown }) => item["@type"] === "Product") : json);
    expect(product.aggregateRating).toMatchObject({ "@type": "AggregateRating", ratingValue: 4.7, reviewCount: 3 });
    expect(product.review).toEqual(expect.arrayContaining([expect.objectContaining({ reviewBody: "Arrived healthy and looks beautiful.", reviewRating: expect.objectContaining({ ratingValue: 5 }) })]));
    const breadcrumb = Array.isArray(json) ? json.find((item: { [key: string]: unknown }) => item["@type"] === "BreadcrumbList") : json["@graph"]?.find((item: { [key: string]: unknown }) => item["@type"] === "BreadcrumbList");
    expect(breadcrumb?.aggregateRating).toBeUndefined();
  });
});
