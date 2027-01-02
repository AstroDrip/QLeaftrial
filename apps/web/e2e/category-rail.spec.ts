import { expect, test, type Page } from "@playwright/test";

// Shop by Category: two whole cards on phones and tablets, three of twelve shop category cards on wider screens,
// in English and Arabic (where the rail runs right to left). Reduced motion disables autoplay.
const WIDTHS = [320, 360, 390, 430, 720, 768, 1024, 1280, 1440];
const expected = (width: number) => (width < 1024 ? 2 : 3);

async function openHome(page: Page, language: "en" | "ar") {
  await page.addInitScript((value) => window.localStorage.setItem("qleaves-language", value), language);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.locator(".home-categories li img").first().waitFor();
  await page.locator(".rail__scroller").scrollIntoViewIfNeeded();
}

function visibleCards(page: Page) {
  return page.evaluate(() => {
    const scroller = document.querySelector(".rail__scroller")!;
    const frame = scroller.getBoundingClientRect();
    let whole = 0;
    const partial: number[] = [];
    for (const card of document.querySelectorAll(".home-categories li")) {
      const box = card.getBoundingClientRect();
      const shown = Math.min(box.right, frame.right) - Math.max(box.left, frame.left);
      if (shown <= 0.5) continue;
      if (shown >= box.width - 1) whole += 1;
      else partial.push(Math.round(shown));
    }
    return { whole, partial, position: Math.round(scroller.scrollLeft), gliding: scroller.hasAttribute("data-gliding") };
  });
}

for (const language of ["en", "ar"] as const) {
  test.describe(`category rail (${language})`, () => {
    for (const width of WIDTHS) {
      test(`shows ${expected(width)} whole cards and no partial card at ${width}px`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.setViewportSize({ width, height: 900 });
        await openHome(page, language);
        await expect.poll(() => visibleCards(page)).toMatchObject({ whole: expected(width), partial: [] });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      });
    }

    test("moves automatically without controls, then respects user interaction", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.mouse.move(1, 1);
      await openHome(page, language);
      const frame = page.locator(".rail__scroller");
      await expect(page.locator(".rail__controls, .rail__arrow")).toHaveCount(0);
      await expect(page.locator(".home-categories li")).toHaveCount(12);
      const start = await visibleCards(page);
      await expect.poll(async () => (await visibleCards(page)).position, { timeout: 8000 }).not.toBe(start.position);
      await frame.evaluate(el => (el as HTMLElement).focus({ preventScroll: true }));
      await expect.poll(async () => {
        const before = await visibleCards(page);
        await page.waitForTimeout(500);
        const after = await visibleCards(page);
        return before.whole === 2 && before.partial.length === 0
          && after.whole === 2 && after.partial.length === 0
          && before.position === after.position;
      }, { timeout: 5000 }).toBe(true);
      const stopped = await visibleCards(page);
      await page.waitForTimeout(4800);
      expect(await visibleCards(page)).toEqual(stopped);
      await frame.evaluate((el, dir) => el.scrollTo({ left: dir * el.scrollWidth, behavior: "auto" }), language === "ar" ? -1 : 1);
      await expect.poll(() => visibleCards(page)).toMatchObject({ whole: 2, partial: [] });
      expect((await visibleCards(page)).position).not.toBe(start.position);
    });

    test("settles on a card edge after a scroll that stops between cards", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.setViewportSize({ width: 768, height: 900 });
      await openHome(page, language);
      await expect.poll(() => visibleCards(page)).toMatchObject({ whole: 2, partial: [] });
      const box = (await page.locator(".rail__scroller").boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(language === "ar" ? -73 : 73, 0);
      await expect.poll(() => visibleCards(page), { timeout: 3_000 }).toMatchObject({ whole: 2, partial: [] });
    });

    test("wide rail links to all twelve shop category cards, with no cloned cards", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.setViewportSize({ width: 1280, height: 900 });
      await openHome(page, language);
      await expect(page.locator(".home-categories li")).toHaveCount(12);
      const images = page.locator(".home-categories li img");
      const imageSources = await images.evaluateAll(nodes => nodes.map(node => node.getAttribute("src")));
      expect(imageSources).toHaveLength(12);
      expect(imageSources.every(source => source?.startsWith("/media/categories/"))).toBe(true);
      const links = page.locator(".home-categories li a");
      const destinations = await links.evaluateAll(nodes => nodes.map(node => node.getAttribute("href")));
      expect(new Set(destinations)).toEqual(new Set(["indoor-premium", "office-plants", "gift-plants", "hanging-plants-succulents", "rare-exotic-plants", "bougainvillea", "outdoor-flowering-plants", "jasmine-varieties-climbers", "trees", "fruits-herbs", "seasonal", "garden-materials"].map(key => `/shop?category=${key}${language === "ar" ? "&lang=ar" : ""}`)));
      await expect.poll(() => visibleCards(page)).toMatchObject({ whole: 3, partial: [], position: 0, gliding: false });
      expect(await page.locator(".rail__scroller").evaluate(frame => frame.scrollWidth - frame.clientWidth)).toBeGreaterThan(2);
    });
  });
}
