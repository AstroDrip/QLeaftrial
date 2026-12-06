import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ArticleBody } from "./BlogPages";
import type { BlogArticle } from "./blog-api";

afterEach(cleanup);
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
});
