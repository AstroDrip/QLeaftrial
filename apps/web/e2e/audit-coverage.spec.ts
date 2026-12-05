import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

// Uses only the existing isolated e2e API. Screenshots contain fixture data.
const overlapAudit = readFileSync(join(__dirname, "../../../scripts/overlap-audit.js"), "utf8");
const viewports = [[320, 740], [390, 844], [430, 932], [768, 1024], [1440, 900]];

for (const [width, height] of viewports) {
  test(`shopping layout and cart evidence at ${width}x${height}`, async ({ page }, info) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    await expect(page.locator(".home-shelf-grid").first()).toBeVisible();
    await page.screenshot({ path: info.outputPath("homepage.png") });
    await page.locator(".rail__scroller").scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("categories.png") });
    await page.locator(".site-footer").scrollIntoViewIfNeeded();
    await expect(page.locator(".site-footer")).toBeVisible();

    for (const path of ["/shop", "/shop?category=Indoor%20Plants", "/shop?q=E2E"]) {
      await page.goto(path);
      const grid = page.getByTestId("product-grid");
      await expect(grid.locator(".product-card").first()).toBeVisible();
      const result = await grid.evaluate((element) => {
        const cards = Array.from(element.children);
        const links = cards.map((card) => card.querySelector("a")!.getAttribute("href"));
        return {
          columns: getComputedStyle(element).gridTemplateColumns.split(" ").length,
          widths: cards.map((card) => card.getBoundingClientRect().width),
          unique: new Set(links).size === links.length,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      expect(result.columns).toBe(width <= 860 ? 2 : 4);
      expect(Math.max(...result.widths) - Math.min(...result.widths)).toBeLessThanOrEqual(1);
      expect(result.unique).toBe(true);
      expect(result.overflow).toBeLessThanOrEqual(1);
      await grid.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath(`listing-${encodeURIComponent(path)}.png`) });
    }

    await page.goto("/plants/e2e-plant-004");
    await expect(page.getByTestId("product-page")).toBeVisible();
    await page.screenshot({ path: info.outputPath("product-detail.png"), fullPage: true });
    await page.getByRole("button", { name: /Add.*cart/i }).first().click();
    await page.goto("/cart");
    const quantity = page.locator(".quantity-stepper input");
    await expect(quantity).toHaveValue("1");
    await page.locator(".quantity-stepper button").last().click();
    await expect(quantity).toHaveValue("2");
    await page.reload();
    await expect(quantity).toHaveValue("2");
    await page.locator(".quantity-stepper button").first().click();
    await expect(quantity).toHaveValue("1");
    await page.screenshot({ path: info.outputPath("cart.png") });
    await page.goto("/checkout");
    await expect(page.locator('input[name="name"]')).toBeVisible();
    await page.screenshot({ path: info.outputPath("checkout.png"), fullPage: true });
    await page.goto("/cart");
    await page.locator(".cart-item__remove").click();
    await expect(page.locator(".cart-page--empty")).toBeVisible();
    expect(errors).toEqual([]);
  });
}

for (const width of [360, 430, 720, 1280]) {
  for (const language of ["en", "ar"]) {
    test(`open shop controls have no overlaps at ${width}px (${language})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.addInitScript((value) => localStorage.setItem("qleaves-language", value), language);
      await page.goto("/shop");
      await expect(page.getByTestId("product-grid")).toBeVisible();
      if (width <= 860) await page.locator(".catalog__category-toggle").click();
      await page.evaluate(() => window.scrollTo(0, 0));
      const overlaps = await page.evaluate((source) => (0, eval)(source) as string[], overlapAudit);
      expect(overlaps).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    });
  }
}
