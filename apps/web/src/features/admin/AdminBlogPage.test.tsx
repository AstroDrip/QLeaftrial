import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminBlogPage } from "./AdminBlogPage";
import type { BlogArticle } from "../blog/blog-api";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { transferableAbortController } from "node:util";

const article: BlogArticle = { id: "fixture", slug: "fixture", title: "Fixture article", excerpt: "Fixture excerpt", author: "Fixture author", topic: "Fixture", language: "en", content: [{ type: "paragraph", text: "**Fixture text**" }], coverId: "fixture-image", images: [{ id: "fixture-image", alt: "Fixture cover" }], published: false, publishedAt: null };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function setup(items: BlogArticle[] = []) {
  // React Router uses Node's Request; its signal must come from Node rather than jsdom.
  vi.stubGlobal("AbortController", transferableAbortController().constructor);
  const fetchMock = vi.fn(async (_url: unknown, init?: RequestInit) => ({ ok: true, status: 200, json: async () => init?.method ? { ...article, ...JSON.parse(String(init.body ?? "{}")) } : { items } }));
  vi.stubGlobal("fetch", fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const router = createMemoryRouter([{ path: "/", element: <AdminBlogPage /> }, { path: "/other", element: <p>Another page</p> }]);
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  return Object.assign(fetchMock, { router });
}
describe("blog content management", () => {
  it("shows the article library and identifies the selected article", async () => {
    setup([article, { ...article, id: "published", title: "Published story", published: true }]);
    expect(await screen.findByRole("heading", { name: "Projects and stories" })).toBeInTheDocument();
    const item = await screen.findByRole("button", { name: "Fixture article · Draft" });
    expect(screen.getByRole("button", { name: "Published story · Published" })).toBeInTheDocument();
    await userEvent.click(item);
    expect(item).toHaveAttribute("aria-current", "true");
    expect(screen.getByLabelText("Title")).toHaveValue(article.title);
  });
  it("creates a draft with no invented publication metadata", async () => {
    const fetchMock = setup();
    await userEvent.click(screen.getByRole("button", { name: "New story" }));
    await userEvent.type(screen.getByLabelText("Title"), "New fixture");
    await userEvent.clear(screen.getByLabelText("URL slug"));
    await userEvent.type(screen.getByLabelText("URL slug"), "new-fixture");
    await userEvent.click(screen.getByRole("button", { name: "Save article" }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true));
    const request = fetchMock.mock.calls.find(([, init]) => init?.method === "POST")![1]!;
    expect(JSON.parse(String(request.body))).toMatchObject({ title: "New fixture", slug: "new-fixture", published: false, author: "", coverId: null });
  });
  it("starts a distinct project draft with project details", async () => {
    const fetchMock = setup();
    await userEvent.click(screen.getByRole("button", { name: "New project" }));
    expect(screen.getByRole("group", { name: "New project" })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Title"), "Office planting");
    await userEvent.click(screen.getByRole("button", { name: "Save project" }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true));
    const request = fetchMock.mock.calls.find(([, init]) => init?.method === "POST")![1]!;
    expect(JSON.parse(String(request.body))).toMatchObject({
      title: "Office planting",
      slug: "office-planting",
      kind: "project",
      published: false,
      project: { sector: "office", productIds: [], beforeId: null, afterId: null },
    });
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
  it("keeps unsaved edits until the editor explicitly discards them", async () => {
    setup([article]);
    await userEvent.click(await screen.findByRole("button", { name: "Fixture article · Draft" }));
    await userEvent.type(screen.getByLabelText("Title"), " changed");
    await userEvent.click(screen.getByRole("button", { name: "New story" }));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.getByLabelText("Title")).toHaveValue("Fixture article changed");
    await userEvent.click(screen.getByRole("button", { name: "New story" }));
    await userEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(screen.getByLabelText("Title")).toHaveValue("");
    expect(screen.getByRole("checkbox", { name: /Publish/ })).not.toBeChecked();
  });
  it("guards route changes and browser reloads, then clears the guard after saving", async () => {
    const fetchMock = setup([article]);
    await userEvent.click(await screen.findByRole("button", { name: "Fixture article · Draft" }));
    await userEvent.type(screen.getByLabelText("Title"), " changed");
    const unloading = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unloading);
    expect(unloading.defaultPrevented).toBe(true);
    await act(async () => { await fetchMock.router.navigate("/other"); });
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    await userEvent.click(screen.getByRole("button", { name: "Save article" }));
    expect(await screen.findByText("Draft saved. It is not visible in the shop.")).toBeInTheDocument();
    const savedUnload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(savedUnload);
    expect(savedUnload.defaultPrevented).toBe(false);
    await act(async () => { await fetchMock.router.navigate("/other"); });
    expect(screen.getByText("Another page")).toBeInTheDocument();
  });
  it("retains edits when saving fails and allows a retry", async () => {
    const fetchMock = setup([article]);
    await userEvent.click(await screen.findByRole("button", { name: "Fixture article · Draft" }));
    await userEvent.type(screen.getByLabelText("Title"), " changed");
    fetchMock.mockRejectedValueOnce(new Error("Connection lost"));
    await userEvent.click(screen.getByRole("button", { name: "Save article" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Connection lost");
    expect(screen.getByLabelText("Title")).toHaveValue("Fixture article changed");
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save article" }));
    expect(await screen.findByText("Draft saved. It is not visible in the shop.")).toBeInTheDocument();
  });
});
