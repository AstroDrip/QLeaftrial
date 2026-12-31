import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closePool } from "../src/lib/pg-pool.js";
import { createApp } from "../src/app.js";
import { createPageMetadataRouter } from "../src/modules/seo/page-metadata.js";
import { insertBlogFixture } from "./sql-fixtures.js";
import { resetDatabase } from "./helpers.js";

const project = {
  sector: "office", location: "West Bay", client: "Example client", completedOn: "2025-10", plantCount: 18,
  titleAr: "مكتب أخضر", excerptAr: "مساحة عمل هادئة بالنباتات.", productIds: [], beforeId: null, afterId: null,
};
const article = (slug: string, extra: Partial<Parameters<typeof insertBlogFixture>[0]> = {}) => ({
  slug, title: "A Greener Office", excerpt: "Plants brought a calmer feel to this workspace.", author: "QLeaves", topic: "Projects",
  language: "en", content: JSON.stringify([{ type: "paragraph", text: "Project details." }]), coverId: null, published: true,
  publishedAt: new Date("2025-10-10T12:00:00.000Z"), kind: "project" as const, project: JSON.stringify(project), ...extra,
});
const shell = "<!doctype html><html lang=\"en\"><head><title>QLeaves</title><meta name=\"description\" content=\"QLeaves\"><meta name=\"robots\" content=\"index, follow\"><meta property=\"og:title\" content=\"QLeaves\"><meta property=\"og:description\" content=\"QLeaves\"><meta property=\"og:type\" content=\"website\"><meta property=\"og:image\" content=\"https://qleaves.qa/brand/qleaves-share-life-in-every-leaf.svg\"><meta property=\"og:locale\" content=\"en_QA\"><script type=\"application/ld+json\" data-qleaves-seo=\"true\">[]</script></head><body><div id=\"root\"></div></body></html>";
const app = createApp({ beforeRoutes: application => application.use(createPageMetadataRouter(async () => shell)) });
function meta(html: string, name: string, key: "name" | "property" = "name") {
  return html.match(new RegExp(`<meta ${key}="${name}" content="([^"]*)"`))?.[1] ?? null;
}

describe("Green Spaces server-rendered SEO metadata", () => {
  beforeEach(resetDatabase);
  afterAll(() => closePool());

  it("renders English project title, excerpt, canonical and social metadata in the initial HTML", async () => {
    await insertBlogFixture(article("office-project"));
    const response = await request(app).get("/green-spaces/office-project").expect(200);
    expect(response.text).toContain("<title>A Greener Office | QLeaves</title>");
    expect(meta(response.text, "description")).toBe(article("x").excerpt);
    expect(response.text).toContain('<html lang="en" dir="ltr">');
    expect(response.text).toContain('rel="canonical" href="https://qleaves.qa/green-spaces/office-project"');
    expect(meta(response.text, "og:url", "property")).toBe("https://qleaves.qa/green-spaces/office-project");
    expect(meta(response.text, "twitter:url")).toBe("https://qleaves.qa/green-spaces/office-project");
    expect(meta(response.text, "og:title", "property")).toBe("A Greener Office | QLeaves");
    expect(meta(response.text, "og:description", "property")).toBe(article("x").excerpt);
    expect(meta(response.text, "og:image", "property")).toBe("https://qleaves.qa/brand/qleaves-share-life-in-every-leaf.svg");
    expect(meta(response.text, "twitter:card")).toBe("summary_large_image");
    expect(meta(response.text, "twitter:title")).toBe("A Greener Office | QLeaves");
    expect(meta(response.text, "twitter:description")).toBe(article("x").excerpt);
    expect(meta(response.text, "twitter:image")).toBe("https://qleaves.qa/brand/qleaves-share-life-in-every-leaf.svg");
    const graph = JSON.parse(response.text.match(/<script type="application\/ld\+json" data-qleaves-seo="true">([\s\S]*?)<\/script>/)?.[1] ?? "[]") as Array<Record<string, unknown>>;
    expect(graph).toContainEqual(expect.objectContaining({ "@type": "Article", headline: "A Greener Office", description: article("x").excerpt, inLanguage: "en" }));
  });

  it("uses Arabic project wording, language canonical, Open Graph, Twitter and hreflang in initial HTML", async () => {
    await insertBlogFixture(article("office-project-ar"));
    const response = await request(app).get("/green-spaces/office-project-ar?lang=ar").expect(200);
    expect(response.text).toContain("<title>مكتب أخضر | QLeaves</title>");
    expect(meta(response.text, "description")).toBe("مساحة عمل هادئة بالنباتات.");
    expect(response.text).toContain('<html lang="ar" dir="rtl">');
    expect(response.text).toContain('rel="canonical" href="https://qleaves.qa/green-spaces/office-project-ar?lang=ar"');
    expect(meta(response.text, "og:url", "property")).toBe("https://qleaves.qa/green-spaces/office-project-ar?lang=ar");
    expect(meta(response.text, "twitter:url")).toBe("https://qleaves.qa/green-spaces/office-project-ar?lang=ar");
    expect(meta(response.text, "og:locale", "property")).toBe("ar_QA");
    expect(meta(response.text, "og:description", "property")).toBe("مساحة عمل هادئة بالنباتات.");
    expect(meta(response.text, "og:image", "property")).toBe("https://qleaves.qa/brand/qleaves-share-life-in-every-leaf.svg");
    expect(meta(response.text, "twitter:card")).toBe("summary_large_image");
    expect(meta(response.text, "twitter:title")).toBe("مكتب أخضر | QLeaves");
    expect(meta(response.text, "twitter:description")).toBe("مساحة عمل هادئة بالنباتات.");
    expect(meta(response.text, "twitter:image")).toBe("https://qleaves.qa/brand/qleaves-share-life-in-every-leaf.svg");
    expect(response.text).toContain('hreflang="en-QA" href="https://qleaves.qa/green-spaces/office-project-ar"');
    expect(response.text).toContain('hreflang="ar-QA" href="https://qleaves.qa/green-spaces/office-project-ar?lang=ar"');
    const graph = JSON.parse(response.text.match(/<script type="application\/ld\+json" data-qleaves-seo="true">([\s\S]*?)<\/script>/)?.[1] ?? "[]") as Array<Record<string, unknown>>;
    expect(graph).toContainEqual(expect.objectContaining({ "@type": "Article", headline: "مكتب أخضر", description: "مساحة عمل هادئة بالنباتات.", inLanguage: "ar" }));
  });

  it("falls back independently for missing Arabic title and excerpt", async () => {
    await insertBlogFixture(article("no-ar-title", { project: JSON.stringify({ ...project, titleAr: "" }) }));
    await insertBlogFixture(article("no-ar-excerpt", { project: JSON.stringify({ ...project, excerptAr: "" }) }));
    const titleFallback = await request(app).get("/green-spaces/no-ar-title?lang=ar").expect(200);
    expect(titleFallback.text).toContain("<title>A Greener Office | QLeaves</title>");
    expect(meta(titleFallback.text, "description")).toBe(project.excerptAr);
    const excerptFallback = await request(app).get("/green-spaces/no-ar-excerpt?lang=ar").expect(200);
    expect(titleFallback.text).toContain("<title>A Greener Office | QLeaves</title>");
    expect(meta(excerptFallback.text, "description")).toBe(article("x").excerpt);
  });

  it("keeps ordinary stories on their own wording and BlogPosting schema even if optional project text is present", async () => {
    await insertBlogFixture(article("ordinary-story", { kind: "story", project: JSON.stringify(project) }));
    const response = await request(app).get("/green-spaces/ordinary-story?lang=ar").expect(200);
    expect(response.text).toContain("<title>A Greener Office | QLeaves</title>");
    expect(meta(response.text, "description")).toBe(article("x").excerpt);
    expect(response.text).toContain('rel="canonical" href="https://qleaves.qa/green-spaces/ordinary-story"');
    expect(response.text).not.toContain('hreflang="ar-QA"');
    const graph = JSON.parse(response.text.match(/<script type="application\/ld\+json" data-qleaves-seo="true">([\s\S]*?)<\/script>/)?.[1] ?? "[]") as Array<Record<string, unknown>>;
    expect(graph).toContainEqual(expect.objectContaining({ "@type": "BlogPosting", headline: "A Greener Office", inLanguage: "en" }));
  });

  it("handles missing, malformed and unpublished project data without crashing or inventing metadata", async () => {
    await insertBlogFixture(article("no-project-json", { project: null }));
    await insertBlogFixture(article("bad-project-json", { project: "{invalid" }));
    await insertBlogFixture(article("hidden-project", { published: false }));
    for (const slug of ["no-project-json", "bad-project-json"]) {
      const response = await request(app).get(`/green-spaces/${slug}?lang=ar`).expect(200);
      expect(response.text).toContain("<title>A Greener Office | QLeaves</title>");
      expect(meta(response.text, "description")).toBe(article("x").excerpt);
      expect(meta(response.text, "description")).not.toBe("");
    }
    expect((await request(app).get("/green-spaces/hidden-project")).status).toBe(404);
    expect((await request(app).get("/green-spaces/not-a-project")).status).toBe(404);
    const api = await request(app).get("/api/v1/blog/bad-project-json").expect(200);
    expect(api.body.project).toBeNull();
  });

  it("emits Arabic project alternates in the sitemap but no fabricated story alternatives", async () => {
    await insertBlogFixture(article("listed-project"));
    await insertBlogFixture(article("listed-story", { kind: "story", project: null }));
    const response = await request(app).get("/sitemap.xml").expect(200);
    expect(response.headers["content-type"]).toMatch(/^application\/xml/);
    expect(response.text).toContain('<loc>https://qleaves.qa/green-spaces/listed-project</loc>');
    expect(response.text).toContain('hreflang="ar-QA" href="https://qleaves.qa/green-spaces/listed-project?lang=ar"');
    const storyBlock = response.text.match(/<url><loc>https:\/\/qleaves\.qa\/green-spaces\/listed-story<\/loc>[\s\S]*?<\/url>/)?.[0] ?? "";
    expect(storyBlock).not.toContain("hreflang");
  });
});
