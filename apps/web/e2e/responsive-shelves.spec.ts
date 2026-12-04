import { expect, test } from "@playwright/test";

for (const width of [320, 375, 390, 430, 768, 1024, 1280, 1440, 1600, 1920]) {
  test(`home shelves fit and fill their tracks at ${width}px`, async ({ page }, info) => {
    test.skip((width <= 768) !== (info.project.name === "phone"), "Use touch emulation for phone and tablet widths");
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const shelves = page.locator(".home-shelf-grid");
    await expect(shelves.first()).toBeVisible();
    for (const language of ["en", "ar"]) {
      if (language === "ar") {
        await page.evaluate(() => localStorage.setItem("qleaves-language", "ar"));
        await page.reload();
        await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      }
      const measurements = await shelves.evaluateAll((grids) => grids.map((grid) => ({
        cards: grid.children.length,
        occupiedTracks: getComputedStyle(grid).gridTemplateColumns.split(" ").filter((track) => parseFloat(track) > 0).length,
        overflow: grid.scrollWidth - grid.clientWidth,
      })));
      expect(measurements.length).toBeGreaterThan(0);
      for (const grid of measurements) {
        expect(grid.occupiedTracks).toBeLessThanOrEqual(grid.cards);
        expect(grid.overflow).toBeLessThanOrEqual(1);
      }
    }
    const firstCard = shelves.first().locator(".product-card").first();
    await firstCard.evaluate((card) => card.scrollIntoView({ block: "center" }));
    await expect.poll(() => shelves.first().locator(".product-card__media img").evaluateAll((images) => {
      const visible = images.filter((img) => {
        const { top, bottom } = img.getBoundingClientRect();
        return bottom > 0 && top < window.innerHeight;
      }) as HTMLImageElement[];
      return visible.length > 0 && visible.every((img) => img.complete && img.naturalWidth > 0);
    })).toBe(true);
    await page.screenshot({ path: info.outputPath(`shelves-${width}-ar.png`) });
  });
}
