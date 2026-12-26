import { render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Seo, qleavesStructuredData } from "./Seo";
import shell from "../../index.html?raw";

describe("Seo", () => {
  afterEach(() => document.head.querySelectorAll("[data-qleaves-seo]").forEach((node) => node.remove()));

  it("sets canonical, description, Open Graph metadata and structured data", async () => {
    render(<Seo title="Plant collection" description="Shop indoor plants in Qatar." path="/shop" structuredData={{ "@type": "Organization", name: "QLeaves" }} />);
    await waitFor(() => expect(document.title).toBe("Plant collection | QLeaves"));
    expect(document.head.querySelector('link[rel="canonical"]')).toHaveAttribute("href", "https://qleaves.qa/shop");
    expect(document.head.querySelector('meta[name="description"]')).toHaveAttribute("content", "Shop indoor plants in Qatar.");
    expect(document.head.querySelector('meta[property="og:url"]')).toHaveAttribute("content", "https://qleaves.qa/shop");
    expect(document.head.querySelector('script[type="application/ld+json"]')?.textContent).toContain("Organization");
  });

  it("uses the article locale and removes generic share dimensions for a custom photo", async () => {
    const { rerender } = render(<Seo title="Journal" description="Plant care" path="/green-spaces" />);
    expect(document.head.querySelector('meta[property="og:image:width"]')).toHaveAttribute("content", "1200");
    rerender(<Seo title="Article" description="Plant care" path="/green-spaces/article" pageLanguage="ar" image="/media/example.webp" structuredData={{ "@type": "BlogPosting" }} />);
    await waitFor(() => expect(document.head.querySelector('meta[property="og:locale"]')).toHaveAttribute("content", "ar_QA"));
    expect(document.head.querySelector('meta[property="og:type"]')).toHaveAttribute("content", "article");
    expect(document.head.querySelector('meta[property="og:image:width"]')).toBeNull();
    expect(document.head.querySelector('meta[property="og:image:height"]')).toBeNull();
  });

  it("uses one shared identity and never gives the initial SPA shell a homepage canonical", async () => {
    const initial = new DOMParser().parseFromString(shell, "text/html");
    expect(initial.querySelector('link[rel="canonical"]')).toBeNull();
    const initialSchema = initial.querySelector('script[data-qleaves-seo][type="application/ld+json"]');
    expect(JSON.parse(initialSchema!.textContent!)).toEqual(qleavesStructuredData);
    document.head.appendChild(initialSchema!.cloneNode(true));
    const { rerender } = render(<Seo title="Indoor & Outdoor Plants in Qatar" description="Plants in Qatar" path="/" structuredData={qleavesStructuredData} />);
    expect(document.head.querySelectorAll('script[type="application/ld+json"]')).toHaveLength(1);
    rerender(<Seo title="Plant" description="Plant care" path="/plants/plant" structuredData={[{ "@type": "Product" }, { "@type": "BreadcrumbList" }]} />);
    expect(document.head.querySelectorAll('script[type="application/ld+json"]')).toHaveLength(1);
    expect(document.head.querySelector('meta[property="og:type"]')).toHaveAttribute("content", "product");
    expect(document.head.querySelector('link[rel="canonical"]')).toHaveAttribute("href", "https://qleaves.qa/plants/plant");
    const productGraph = JSON.parse(document.head.querySelector('script[type="application/ld+json"]')!.textContent!);
    expect(productGraph.map((item: { "@type": string }) => item["@type"])).toEqual(expect.arrayContaining(["Organization", "WebSite", "Product", "BreadcrumbList"]));
    rerender(<Seo title="Cart" description="Cart" path="/cart" noIndex />);
    const noIndexGraph = JSON.parse(document.head.querySelector('script[type="application/ld+json"]')!.textContent!);
    expect(noIndexGraph.map((item: { "@type": string }) => item["@type"])).toEqual(["Organization", "WebSite"]);
  });

  it("marks error pages noindex", async () => {
    render(<Seo title="Page not found" description="This page does not exist." path="/missing" noIndex />);
    await waitFor(() => expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute("content", "noindex, follow"));
  });
});
