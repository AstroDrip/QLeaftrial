import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminBlogPage } from "./AdminBlogPage";
import type { BlogArticle } from "../blog/blog-api";

const article: BlogArticle = { id: "fixture", slug: "fixture", title: "Fixture article", excerpt: "Fixture excerpt", author: "Fixture author", topic: "Fixture", language: "en", content: [{ type: "paragraph", text: "**Fixture text**" }], coverId: "fixture-image", images: [{ id: "fixture-image", alt: "Fixture cover" }], published: false, publishedAt: null };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function setup(items: BlogArticle[] = []) {
  const fetchMock = vi.fn(async (_url: unknown, init?: RequestInit) => ({ ok: true, status: 200, json: async () => init?.method ? { ...article, ...JSON.parse(String(init.body ?? "{}")) } : { items } }));
  vi.stubGlobal("fetch", fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}><AdminBlogPage /></QueryClientProvider>);
  return fetchMock;
}
describe("blog content management", () => {
  it("creates a draft with no invented publication metadata", async () => {
    const fetchMock = setup();
    await userEvent.click(screen.getByRole("button", { name: "New article" }));
    await userEvent.type(screen.getByLabelText("Title"), "New fixture");
    await userEvent.type(screen.getByLabelText("URL slug"), "new-fixture");
    await userEvent.click(screen.getByRole("button", { name: "Save article" }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true));
    const request = fetchMock.mock.calls.find(([, init]) => init?.method === "POST")![1]!;
    expect(JSON.parse(String(request.body))).toMatchObject({ title: "New fixture", slug: "new-fixture", published: false, author: "", coverId: null });
  });
  it("previews draft formatting through private image routes and explicitly publishes on save", async () => {
    const fetchMock = setup([article]);
    await userEvent.click(await screen.findByRole("button", { name: "Fixture article · Draft" }));
    await userEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.getByText("Fixture text").tagName).toBe("STRONG");
    expect(screen.getAllByRole("img").every(image => image.getAttribute("src")?.startsWith("/api/v1/admin/blog/images/"))).toBe(true);
    await userEvent.click(screen.getByRole("checkbox", { name: /Publish/ }));
    await userEvent.click(screen.getByRole("button", { name: "Save article" }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(true));
    const request = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT")![1]!;
    expect(JSON.parse(String(request.body)).published).toBe(true);
    expect(fetchMock.mock.calls.every(([url]) => String(url).includes("/admin/blog"))).toBe(true);
  });
});
