import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ArticleBody, BlogPage, BlogArticlePage } from "./BlogPages";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { BlogArticle } from "./blog-api";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.head.querySelectorAll("[data-qleaves-seo]").forEach(node => node.remove()); });
const article: BlogArticle = { id: "fixture", slug: "fixture", title: "Fixture article", excerpt: "Fixture excerpt", author: "Fixture author", topic: "Fixture topic", language: "en", published: false, publishedAt: null, coverId: "cover", images: [{ id: "cover", alt: "Fixture cover" }], content: [{ type: "paragraph", text: "**Bold** and *italic* <script>alert(1)</script>" }, { type: "heading", text: "Care notes" }, { type: "list", text: "First\nSecond" }, { type: "image", imageId: "cover", text: "Fixture caption" }] };
describe("blog formatting and private preview", () => {
  it("renders formatting without interpreting arbitrary HTML", () => {
    const { container } = render(<ArticleBody article={article} admin />);
    expect(screen.getByText("Bold").tagName).toBe("STRONG");
    expect(screen.getByText("italic").tagName).toBe("EM");
    expect(container.querySelector("script")).toBeNull();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("Fixture caption")).toBeInTheDocument();
    expect(screen.getAllByRole("img")[0]).toHaveAttribute("src", "/api/v1/admin/blog/images/cover");
  });
  it("uses public image routes and Arabic reading direction on public articles", () => {
    const { container } = render(<ArticleBody article={{ ...article, language: "ar" }} />);
    expect(container.querySelector("article")).toHaveAttribute("dir", "rtl");
    expect(screen.getAllByRole("img")[0]).toHaveAttribute("src", "/api/v1/blog/images/cover");
  });
  it.each([[404, "noindex, follow"], [503, "index, follow"]] as const)("treats article HTTP %s appropriately for indexing", async (status, robots) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status, json: async () => ({}) }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(<QueryClientProvider client={client}><MemoryRouter initialEntries={["/blog/missing"]}><Routes><Route path="/blog/:slug" element={<BlogArticlePage />} /></Routes></MemoryRouter></QueryClientProvider>);
    await screen.findByRole("heading", { name: "Article unavailable" });
    expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute("content", robots);
    expect(document.head.querySelector('link[rel="canonical"]')).toHaveAttribute("href", "https://qleaves.qa/green-spaces/missing");
  });
  it("recovers a failed public list without requiring a page reload", async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error("Offline")).mockResolvedValue({ ok: true, json: async () => ({ items: [article] }) });
    vi.stubGlobal("fetch", fetchMock);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(<QueryClientProvider client={client}><MemoryRouter><BlogPage /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByRole("alert")).toHaveTextContent("Articles could not be loaded.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: "Fixture article" })).toHaveAttribute("href", "/green-spaces/fixture");
  });
});
