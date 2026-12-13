import { expect, test } from "@playwright/test";

// Runs only against the isolated e2e API configured by Playwright.
for (const lang of ["en", "ar"] as const) {
  test(`product filters fit and work with keyboard at all requested sizes (${lang})`, async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "This test explicitly sets every viewport size");
    await page.addInitScript(value => localStorage.setItem("qleaves-language", value), lang);
    expect((await page.request.post("/api/v1/auth/login", { data: { password: process.env.E2E_ADMIN_PASSWORD ?? "taimuomar" } })).ok()).toBe(true);
    await page.goto("/admin/products");
    const toolbar = page.locator(".product-filters");
    const disclosure = toolbar.locator('button[aria-controls="product-filter-options"]');
    await disclosure.focus();
    await page.keyboard.press("Enter");
    await expect(disclosure).toHaveAttribute("aria-expanded", "true");
    const category = toolbar.getByRole("combobox", { name: lang === "en" ? "Category" : "التصنيف", exact: true });
    await category.selectOption("indoor");
    const child = toolbar.getByRole("combobox", { name: lang === "en" ? "Subcategory" : "التصنيف الفرعي", exact: true });
    await child.selectOption("gift-plants");
    await expect(disclosure).toContainText("1");
    for (const width of [320, 360, 390, 430, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      const bounds = await toolbar.evaluate(element => {
        const outer = element.getBoundingClientRect();
        return [...element.querySelectorAll("input,select,button")].filter(node => (node as HTMLElement).offsetParent !== null).every(node => {
          const rect = node.getBoundingClientRect();
          return rect.left >= outer.left - 1 && rect.right <= outer.right + 1 && rect.width > 0;
        });
      });
      expect(bounds, `controls contained at ${width}px`).toBe(true);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => { document.body.style.zoom = "2"; });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.evaluate(() => { document.body.style.zoom = ""; });
    await disclosure.focus();
    await page.keyboard.press("Space");
    await expect(disclosure).toHaveAttribute("aria-expanded", "false");
    await expect(toolbar.locator("#product-filter-options")).toBeHidden();
  });
}
