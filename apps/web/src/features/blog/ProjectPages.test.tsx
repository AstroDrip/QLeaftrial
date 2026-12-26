import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ArticleBody, BlogPage } from "./BlogPages";
import type { BlogArticle } from "./blog-api";
import { slugFrom } from "../admin/AdminBlogPage";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const project: BlogArticle = { id: "p", slug: "office", title: "West Bay office", excerpt: "Forty plants.", author: "", topic: "", language: "en", content: [], coverId: "c", published: true, publishedAt: null, kind: "project", featured: true,
  images: [{ id: "c", alt: "Cover" }, { id: "b", alt: "Bare desk" }, { id: "a", alt: "Green desk" }, { id: "g", alt: "Lobby" }],
  project: { sector: "office", location: "West Bay", client: "", completedOn: "2026-11", plantCount: 40, titleAr: "", excerptAr: "", productIds: [], beforeId: "b", afterId: "a" },
  plants: [{ id: "1", slug: "snake-plant", name: "Snake Plant", nameAr: null, priceQar: 75, imageUrl: null }] };
const story: BlogArticle = { ...project, id: "s", slug: "care", title: "Care notes", kind: "story", featured: false, project: null, plants: undefined };

describe("Green Spaces", () => {
  it("shows a project's facts, comparison, remaining photos and plants", () => {
    render(<MemoryRouter><ArticleBody article={project} /></MemoryRouter>);
    expect(screen.getByText("West Bay")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("slider", { name: "Compare before and after" }), { target: { value: "80" } });
    expect(screen.getByRole("slider")).toHaveAttribute("aria-valuetext", "80%");
    expect(screen.getByRole("button", { name: "Enlarge photo 1: Lobby" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Bare desk/ })).toBeNull();
    expect(screen.getByRole("link", { name: "Snake Plant" })).toHaveAttribute("href", "/plants/snake-plant");
  });

  it("filters between kinds of space and the journal", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ items: [project, story] }) }));
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}><MemoryRouter><BlogPage /></MemoryRouter></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Journal" }));
    expect(screen.queryByRole("link", { name: "West Bay office" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Offices" }));
    expect(screen.getByRole("link", { name: "West Bay office" })).toHaveAttribute("href", "/green-spaces/office");
    expect(screen.getByText("40 plants")).toBeInTheDocument();
  });

  it("makes a web address from a title, including an Arabic one", () => {
    expect(slugFrom("Café Lobby, Lusail!", "project")).toBe("cafe-lobby-lusail");
    expect(slugFrom("مكتب", "project")).toMatch(/^project-\d{4}-\d{2}-\d{2}-[a-z0-9]{4}$/);
  });
});
