import { expect, test } from "@playwright/test";

// Long, synthetic bilingual text; the API is the isolated Playwright test server.
const english = "A leafy plant brings texture to a bright room. ".repeat(24).trim();
const arabic = "تضيف النبتة الخضراء ملمساً جميلاً إلى الغرفة المضيئة. ".repeat(24).trim();
for (const language of ["en", "ar"] as const) {
  test(`long product descriptions remain visible on desktop and mobile (${language})`, async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "This test sets its own viewports");
    await page.addInitScript(lang => localStorage.setItem("qleaves-language", lang), language);
    await page.route(/\/api\/v1\/products\/e2e-care-fern(?:\?.*)?$/, async route => {
      const response = await route.fetch(); const product = await response.json();
      await route.fulfill({ response, json: { ...product, description: english, descriptionAr: arabic } });
    });
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/plants/e2e-care-fern${language === "ar" ? "?lang=ar" : ""}`);
      const description = page.locator(".product-detail__description");
      await expect(description).toHaveText(language === "ar" ? arabic : english);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      const style = await description.evaluate(element => ({ overflow: getComputedStyle(element).overflowY, clamp: getComputedStyle(element).getPropertyValue("-webkit-line-clamp") }));
      expect(style.overflow).toBe("visible");
      expect(["none", ""]).toContain(style.clamp);
    }
  });
}
