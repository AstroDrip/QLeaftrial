import { expect, test, type Page } from "@playwright/test";

// Shop by Category: two whole cards on phones and tablets, all three owner-defined roots on wider screens,
// in English and Arabic (where the rail runs right to left). The full row should not loop when it fits.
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

    test("stays still without playback controls and can be scrolled manually", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await openHome(page, language);
      const frame = page.locator(".rail__scroller");
      await expect(page.locator(".rail__controls, .rail__arrow")).toHaveCount(0);
      await expect(page.locator(".home-categories li")).toHaveCount(3);
      const start = await visibleCards(page);
      await page.waitForTimeout(3200);
      expect(await visibleCards(page)).toEqual(start);
      await frame.evaluate((el, dir) => el.scrollTo({ left: dir * el.scrollWidth, behavior: "auto" }), language === "ar" ? -1 : 1);
      await expect.poll(() => visibleCards(page)).toMatchObject({ whole: 2, partial: [] });
      expect((await visibleCards(page)).position).not.toBe(start.position);
    });

    test("settles on a card edge after a scroll that stops between cards", async ({ page }) => {
      await page.setViewportSize({ width: 768, height: 900 });
      await openHome(page, language);
      await expect.poll(() => visibleCards(page)).toMatchObject({ whole: 2, partial: [] });
      const box = (await page.locator(".rail__scroller").boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(language === "ar" ? -73 : 73, 0);
      await expect.poll(() => visibleCards(page), { timeout: 3_000 }).toMatchObject({ whole: 2, partial: [] });
    });

    test("wide rail shows only the three root categories, without cloning or scrolling", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await openHome(page, language);
      await expect(page.locator(".home-categories li")).toHaveCount(3);
      const links = page.locator(".home-categories li a");
      await expect(links.nth(0)).toHaveAttribute("href", "/shop?category=indoor");
      await expect(links.nth(1)).toHaveAttribute("href", "/shop?category=outdoor");
      await expect(links.nth(2)).toHaveAttribute("href", "/shop?category=garden-materials");
      await expect.poll(() => visibleCards(page)).toMatchObject({ whole: 3, partial: [], position: 0, gliding: false });
      expect(await page.locator(".rail__scroller").evaluate(frame => frame.scrollWidth - frame.clientWidth)).toBeLessThanOrEqual(2);
    });
  });
}
