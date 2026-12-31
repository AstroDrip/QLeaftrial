import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createPageMetadataRouter } from "../src/modules/seo/page-metadata.js";

const shell = `<!doctype html><html lang="en"><head><title>QLeaves</title><meta name="description" content="QLeaves"><meta name="robots" content="index, follow"><meta property="og:title" content="QLeaves"><meta property="og:description" content="QLeaves"><meta property="og:type" content="website"><meta property="og:image" content="https://qleaves.qa/brand/qleaves-share-life-in-every-leaf.svg"><meta property="og:locale" content="en_QA"><script type="application/ld+json" data-qleaves-seo="true">{}</script></head><body><div id="root"></div></body></html>`;
const app = createApp({ beforeRoutes: application => application.use(createPageMetadataRouter(async () => shell)) });
const arabicTitle = "\u0646\u0628\u0627\u062a\u0627\u062a \u062f\u0627\u062e\u0644\u064a\u0629 \u0648\u062e\u0627\u0631\u062c\u064a\u0629 \u0641\u064a \u0642\u0637\u0631 | QLeaves";
const arabicDescription = "QLeaves \u0645\u062a\u062c\u0631 \u0625\u0644\u0643\u062a\u0631\u0648\u0646\u064a \u0644\u0644\u0646\u0628\u0627\u062a\u0627\u062a \u0641\u064a \u0642\u0637\u0631: \u0646\u0628\u0627\u062a\u0627\u062a \u062f\u0627\u062e\u0644\u064a\u0629 \u0648\u062e\u0627\u0631\u062c\u064a\u0629 \u0645\u062e\u062a\u0627\u0631\u0629 \u0628\u0639\u0646\u0627\u064a\u0629 \u0645\u0639 \u0627\u0644\u062a\u0648\u0635\u064a\u0644 \u062f\u0627\u062e\u0644 \u0642\u0637\u0631.";

describe("server-rendered Arabic homepage metadata", () => {
  it("serves /ar with Arabic document language, RTL direction and the /ar canonical", async () => {
    const response = await request(app).get("/ar").set("Accept", "text/html").expect(200);
    expect(response.headers["content-type"]).toMatch(/text\/html/);
    expect(response.text).toContain('<html lang="ar" dir="rtl">');
    expect(response.text).toContain(arabicTitle);
    expect(response.text).toContain(`name="description" content="${arabicDescription}"`);
    expect(response.text).toContain('property="og:locale" content="ar_QA"');
    expect(response.text).toContain('rel="canonical" href="https://qleaves.qa/ar"');
    expect(response.text).toContain('hreflang="en-QA" href="https://qleaves.qa/"');
    expect(response.text).toContain('hreflang="ar-QA" href="https://qleaves.qa/ar"');
  });

  it("keeps the historic /?lang=ar server route compatible for Vercel and direct API requests", async () => {
    const response = await request(app).get("/?lang=ar").set("Accept", "text/html").expect(200);
    expect(response.text).toContain('<html lang="ar" dir="rtl">');
    expect(response.text).toContain('rel="canonical" href="https://qleaves.qa/ar"');
  });
});
