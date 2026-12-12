import { expect, test, type Page } from "@playwright/test";

// Product photographs change by themselves, by crossfade, without the customer scrolling, on cards and on the
// product page. The storefront runs alone here; the API answers below are fixed so the products and their photos
// are known (the photos are real files in apps/web/public/media/plants).
const photo = (base: string, sortOrder: number) => [
  { url: `/media/plants/${base}-640.webp`, altText: "Corn plant", width: 640, height: 640, purpose: "catalog", sortOrder },
  { url: `/media/plants/${base}-1024.webp`, altText: "Corn plant", width: 1024, height: 1024, purpose: "detail", sortOrder: sortOrder + 1 },
];
const product = (slug: string, name: string, media: ReturnType<typeof photo>) => ({
  id: slug, slug, name, nameAr: null, description: "A plant used in tests.", descriptionAr: null, category: "Indoor Plants", categoryAr: "نباتات داخلية",
  light: null, lightAr: null, priceQar: 99, compareAtPriceQar: null, featured: false, scientificName: null, searchAliases: null, careLevel: "easy",
  placement: "indoor", watering: null, wateringAr: null, createdAt: "2026-11-10T00:00:00.000Z", image: media[0] ?? null, media,
});
const three = product("three-photos", "Three Photos", [...photo("corn-plant", 0), ...photo("corn-plant-2", 2), ...photo("corn-plant-3", 4)]);
const two = product("two-photos", "Two Photos", [...photo("aloe-vera-v2", 0), ...photo("aloe-vera-v2-2", 2)].map((item) => ({ ...item, url: item.url.replace("-1024", item.purpose === "detail" ? "-1024" : "-640") })));
const one = product("one-photo", "One Photo", photo("corn-plant", 0));
const catalogue = { version: "2026-11-17T00:00:00.000Z", generatedAt: "2026-11-17T00:00:00.000Z", productCount: 3, products: [three, two, one] };

async function serveProducts(page: Page) {
  await page.route("**/api/v1/catalogue", (route) => route.fulfill({ json: catalogue }));
  await page.route("**/catalogue/catalogue.json", (route) => route.fulfill({ json: catalogue }));
  await page.route("**/api/v1/products?**", (route) => route.fulfill({ json: { items: catalogue.products, page: 1, pageSize: 24, totalItems: 3, totalPages: 1 } }));
  await page.route("**/api/v1/products/filters**", (route) => route.fulfill({ json: { categories: ["Indoor Plants"], lights: [], categoryCounts: { "Indoor Plants": 3 } } }));
  await page.route(/\/api\/v1\/products\/(three-photos|two-photos|one-photo)/, (route) => {
    const slug = new URL(route.request().url()).pathname.split("/").pop();
    return route.fulfill({ json: catalogue.products.find((item) => item.slug === slug) });
  });
}

const card = (page: Page, slug: string) => page.locator(".product-card").filter({ has: page.getByTestId(`view-${slug}`) });

for (const language of ["en", "ar"] as const) {
  test.describe(`product photos (${language})`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((value) => window.localStorage.setItem("qleaves-language", value), language);
      await serveProducts(page);
    });

    test("a card on screen changes photograph by itself, by crossfade, with no blank frame and no movement", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto("/shop", { waitUntil: "domcontentloaded" });
      const slideshow = card(page, "three-photos").locator("[data-photos]");
      // The first visit can wait on the test server compiling the page.
      await expect(slideshow).toHaveAttribute("data-photos", "3", { timeout: 20_000 });
      await slideshow.scrollIntoViewIfNeeded();
      await expect(slideshow).toBeInViewport({ ratio: 0.6 });
      const boxBefore = await slideshow.boundingBox();
      const frames = await slideshow.evaluate((element) => new Promise<Array<{ photo: string | null; opacities: number[] }>>((resolve) => {
        const out: Array<{ photo: string | null; opacities: number[] }> = [];
        const start = performance.now();
        const sample = () => {
          const box = element.querySelector(".photo-crossfade")!;
          out.push({ photo: box.getAttribute("data-photo"), opacities: [...box.querySelectorAll(".photo-crossfade__layer")].map((layer) => Number(getComputedStyle(layer).opacity)) });
          if (performance.now() - start < 7_000) requestAnimationFrame(sample); else resolve(out);
        };
        requestAnimationFrame(sample);
      }));
      expect(new Set(frames.map((frame) => frame.photo)).size).toBeGreaterThan(1);
      // During a change both photographs are on screen, the new one part-way faded in, the old one fully shown.
      expect(frames.some((frame) => frame.opacities.length === 2 && frame.opacities[0] === 1 && frame.opacities[1] > 0.1 && frame.opacities[1] < 0.9)).toBe(true);
      expect(frames.every((frame) => frame.opacities.some((value) => value >= 0.99))).toBe(true);
      expect(await slideshow.boundingBox()).toEqual(boxBefore);
    });

    test("mobile long press reveals details without moving cards or covering the photo", async ({ page }, info) => {
      test.skip(info.project.name !== "phone", "The desktop hover interaction is covered separately");
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.setViewportSize({ width: 390, height: 900 });
      await page.goto("/shop", { waitUntil: "domcontentloaded" });
      const tile = card(page, "three-photos");
      const media = tile.locator(".product-card__media");
      const details = tile.locator(".product-card__details");
      const neighbour = card(page, "two-photos");
      const nextRow = card(page, "one-photo");
      await expect(page.getByTestId("product-grid")).toHaveAttribute("aria-busy", "false");
      await expect(tile.locator(".product-card__disclosure")).toHaveCount(0);
      await media.scrollIntoViewIfNeeded();
      await expect(media).toBeInViewport({ ratio: 0.9 });
      const before = (await media.boundingBox())!;
      const neighbourBefore = await neighbour.boundingBox();
      const nextRowBefore = await nextRow.boundingBox();
      const tileBefore = await tile.boundingBox();
      expect(before && tileBefore && neighbourBefore && nextRowBefore).toBeTruthy();
      expect(neighbourBefore!.y).toBeCloseTo(tileBefore!.y, 0);
      expect(nextRowBefore!.y).toBeGreaterThan(tileBefore!.y);
      const x = before.x + before.width / 2, y = before.y + before.height / 2;
      // The Chromium touch project receives actual touch input, including the resulting pointer events.
      const touch = await page.context().newCDPSession(page);
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      try {
        await expect(details).toBeVisible();
        await expect(details).toHaveCSS("position", "absolute");
        const after = (await media.boundingBox())!;
        const panel = (await details.boundingBox())!;
        expect(after).toEqual(before);
        expect(panel.y).toBeGreaterThanOrEqual(after.y + after.height - 1);
        expect(await neighbour.boundingBox()).toEqual(neighbourBefore);
        expect(await nextRow.boundingBox()).toEqual(nextRowBefore);
      } finally {
        await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await touch.detach();
      }
      await expect(details).toBeHidden();
      await expect(page).toHaveURL(/\/shop(?:[?#]|$)/);
      // A subsequent ordinary tap must still open the product, not be swallowed by the hold.
      const target = (await media.boundingBox())!;
      await page.touchscreen.tap(target.x + target.width / 2, target.y + target.height / 2);
      await expect(page).toHaveURL(/\/plants\/three-photos(?:[?#]|$)/);
    });

    test("desktop hover reveals details without moving adjacent product cards", async ({ browser, baseURL }) => {
      const context = await browser.newContext({
        baseURL,
        viewport: { width: 1280, height: 900 },
        screen: { width: 1280, height: 900 },
        isMobile: false,
        hasTouch: false,
        deviceScaleFactor: 1,
        reducedMotion: "reduce"
      });
      try {
        const page = await context.newPage();

        const capabilities = await page.evaluate(() => ({
          hover: matchMedia("(hover: hover)").matches,
          finePointer: matchMedia("(pointer: fine)").matches,
          touchPoints: navigator.maxTouchPoints
        }));

        expect(capabilities).toEqual({
          hover: true,
          finePointer: true,
          touchPoints: 0
        });
        await page.addInitScript(value => localStorage.setItem("qleaves-language", value), language);
        await serveProducts(page);
        await page.goto("/shop", { waitUntil: "domcontentloaded" });
        const tile = card(page, "three-photos");
        const neighbor = card(page, "two-photos");
        const media = tile.locator(".product-card__media");
        await media.scrollIntoViewIfNeeded();
        const before = await neighbor.boundingBox();
        await tile.hover({
          position: await media.evaluate(element => {
            const image = element.getBoundingClientRect();
            const parent = element.closest(".product-card");
            if (!parent) throw new Error("Product card not found");
            const card = parent.getBoundingClientRect();
            return {
              x: image.left - card.left + image.width / 2,
              y: image.top - card.top + image.height / 2
            };
          })
        });
        const panel = tile.locator(".product-card__details");
        await expect(panel).toBeVisible();
        await expect(panel).toHaveCSS("position", "absolute");
        expect(await neighbor.boundingBox()).toEqual(before);
        const image = (await media.boundingBox())!;
        const detail = (await panel.boundingBox())!;
        expect(detail.y).toBeGreaterThanOrEqual(image.y + image.height - 1);
        await panel.hover();
        await expect(panel).toBeVisible();
        await page.mouse.move(1, 1);
        await expect(panel).toBeHidden();
      } finally { await context.close(); }
    });

    test("uses each product's own number of photographs, and none twice", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto("/shop", { waitUntil: "domcontentloaded" });
      await expect(card(page, "two-photos").locator("[data-photos]")).toHaveAttribute("data-photos", "2", { timeout: 20_000 });
      await expect(card(page, "one-photo").locator("[data-photos]")).toHaveCount(0);
      await expect(card(page, "one-photo").locator("img")).toHaveCount(1);
    });

    test("the product page plays by itself and lets the customer choose a photograph", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/plants/three-photos", { waitUntil: "domcontentloaded" });
      const thumbs = page.locator(".product-gallery__thumb");
      await expect(thumbs).toHaveCount(3, { timeout: 20_000 });
      await expect(thumbs.nth(0)).toHaveAttribute("aria-pressed", "true");
      // An automatic change follows the first photograph once the gallery is visible.
      await expect(thumbs.nth(1)).toHaveAttribute("aria-pressed", "true", { timeout: 12_000 });
      await thumbs.nth(2).click();
      await expect(thumbs.nth(2)).toHaveAttribute("aria-pressed", "true");
      await page.waitForTimeout(7_000);
      await expect(thumbs.nth(2)).toHaveAttribute("aria-pressed", "true"); // the customer's choice holds
      await page.locator(".product-gallery__step").first().click();
      await expect(thumbs.nth(1)).toHaveAttribute("aria-pressed", "true");
    });

    test("stays on the first photograph for visitors who asked for reduced motion", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto("/shop", { waitUntil: "domcontentloaded" });
      const box = card(page, "three-photos").locator(".photo-crossfade");
      await expect(box).toHaveAttribute("data-photo", "0", { timeout: 20_000 });
      await page.waitForTimeout(7_000);
      await expect(box).toHaveAttribute("data-photo", "0");
    });
  });
}
