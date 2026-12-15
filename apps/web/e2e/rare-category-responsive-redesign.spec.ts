import { expect, test } from "@playwright/test";

test("rare category artwork remains square and visible on mobile and desktop", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "This test sets both viewport sizes");
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const link = page.locator('.home-categories a[href="/shop?category=rare-exotic-plants"]');
    await link.scrollIntoViewIfNeeded();
    const image = link.locator("img");
    await expect(image).toHaveAttribute("src", /rare-exotic-plants-640\.webp$/);
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    const size = await image.boundingBox();
    expect(Math.abs(size!.width - size!.height)).toBeLessThan(1);
    await expect(image).toHaveCSS("object-fit", "cover");
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await link.screenshot({ path: info.outputPath(`rare-category-${width}.png`) });
  }
});
