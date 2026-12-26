import { expect, test, type Page } from "@playwright/test";

test("phone homepage keeps two products per row", async ({ page }, info) => {
  test.skip(info.project.name === "desktop", "Phone layout check");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const shelf = page.locator(".home-shelf-grid").first();
  await expect(shelf).toBeVisible();
  await expect.poll(() => shelf.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(/\s+/).filter(track => parseFloat(track) > 0).length)).toBe(2);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

// These tests use the isolated e2e API from playwright.config.ts, never live Supabase.
const TEST_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "taimuomar";
async function noOverflow(page: Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}
async function language(page: Page, value: "en" | "ar") {
  await page.addInitScript((lang) => localStorage.setItem("qleaves-language", lang), value);
}
async function login(page: Page) {
  expect((await page.request.post("/api/v1/auth/login", { data: { password: TEST_PASSWORD } })).ok()).toBe(true);
}

for (const lang of ["en", "ar"] as const) {
  test(`compact category menu stays inside its rounded sheet (${lang})`, async ({ page }, info) => {
    test.skip(info.project.name === "desktop", "Desktop uses the unchanged inline navigation");
    await page.setViewportSize({ width: 320, height: 700 });
    await language(page, lang);
    await page.goto("/");
    await page.locator(".site-header__menu").click();
    const menu = page.locator(".site-menu[data-open=true]");
    const indoor = menu.locator('button[aria-controls="site-menu-children-indoor"]');
    const outdoor = menu.locator('button[aria-controls="site-menu-children-outdoor"]');
    const indoorChildren = menu.locator("#site-menu-children-indoor");
    const outdoorChildren = menu.locator("#site-menu-children-outdoor");
    await expect(indoor).toHaveAttribute("aria-expanded", "false");
    await expect(outdoor).toHaveAttribute("aria-expanded", "false");
    await expect(indoorChildren).toBeHidden();
    await indoor.click();
    await expect(indoorChildren).toHaveAttribute("data-expanded", "true");
    await expect(indoorChildren).toBeVisible();
    await expect(indoorChildren).toHaveCSS("transition-property", /grid-template-rows/);
    await outdoor.click();
    await expect(indoorChildren).toHaveAttribute("aria-hidden", "true");
    await expect(indoorChildren).toBeHidden();
    await expect(outdoorChildren).toBeVisible();
    await expect(outdoor).toHaveAttribute("aria-expanded", "true");
    const about = menu.locator(`a[href="/about${lang === "ar" ? "?lang=ar" : ""}"]`);
    await about.scrollIntoViewIfNeeded();
    await expect.poll(async () => {
      const [sheet, link] = await Promise.all([menu.locator(".site-menu__scroll").boundingBox(), about.boundingBox()]);
      return Boolean(sheet && link && link.y >= sheet.y - 1 && link.y + link.height <= sheet.y + sheet.height + 1);
    }).toBe(true);
    await noOverflow(page);
    // Direct category navigation remains a link, not the accordion toggle.
    await menu.locator(`a[href="/shop?category=indoor${lang === "ar" ? "&lang=ar" : ""}"]`).click();
    await expect(page).toHaveURL(/\/shop\?category=indoor/);
    await expect(menu).toHaveCount(0);
    await page.locator(".site-header__menu").click();
    await expect(indoor).toHaveAttribute("aria-expanded", "false");
    await expect(outdoor).toHaveAttribute("aria-expanded", "false");
  });

  test(`office enquiry layout and contact action (${lang})`, async ({ page }, info) => {
    if (info.project.name !== "desktop") await page.setViewportSize({ width: 390, height: 844 });
    await language(page, lang);
    await page.goto("/services");
    const photos = page.locator(".services-gallery .service-photo");
    await expect(photos).toHaveCount(4);
    for (const photo of await photos.all()) {
      await photo.scrollIntoViewIfNeeded();
      await expect.poll(() => photo.evaluate(img => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0 && (img as HTMLImageElement).naturalWidth === (img as HTMLImageElement).naturalHeight)).toBe(true);
    }
    const section = page.locator("#service-enquiry");
    const intro = section.locator(".brand-enquiry__intro");
    const guide = section.locator(".brand-enquiry__guide");
    const cta = section.locator(".brand-enquiry__contact");
    await expect(cta).toHaveAttribute("href", "https://wa.me/97452040988");
    await expect(guide.locator("li")).toHaveCount(3);
    await expect.poll(async () => {
      const [a, b, c] = await Promise.all([intro.boundingBox(), guide.boundingBox(), cta.boundingBox()]);
      if (!a || !b || !c) return false;
      return c.y >= a.y + a.height + 12 && (info.project.name === "desktop" || c.y >= b.y + b.height + 12);
    }).toBe(true);
    await noOverflow(page);
  });

  test(`admin product, blog and sales responsive layouts (${lang})`, async ({ page }, info) => {
    if (info.project.name !== "desktop") await page.setViewportSize({ width: 390, height: 844 });
    await language(page, lang);
    await login(page);
    await page.goto("/admin/products");
    await page.locator("#admin-products-search-input").fill("E2E Care Fern");
    const card = page.locator(".admin-product-card").filter({ has: page.getByRole("heading", { name: lang === "en" ? "E2E Care Fern" : "سرخس العناية للاختبار" }) });
    await expect(card).toHaveCount(1);
    await expect(card.locator(".admin-product-panel textarea")).toHaveCount(0);
    await expect(card.locator(".admin-product-card__field input")).toBeVisible();
    const category = card.locator(".admin-product-category-quick");
    await expect(category).not.toHaveAttribute("open", "");
    await category.locator("summary").first().click();
    await expect(category.locator("select")).toBeVisible();
    await category.locator("summary").first().click();
    await expect(category.locator("select")).toHaveCount(0);
    await card.locator(".admin-product-card__expand").click();
    await expect(card.locator(".admin-product-card__field input")).toBeVisible();
    await expect(card.getByText(/suitable spaces|المساحات المناسبة/i)).toHaveCount(0);
    const sections = card.locator(".admin-product-sections button");
    const general = card.locator(".admin-product-panel").nth(0);
    const media = card.locator(".admin-product-panel").nth(1);
    const care = card.locator(".admin-product-panel").nth(2);
    await expect(general.locator("textarea")).toBeVisible();
    await expect(general.locator('input[aria-label$=" height"]')).toBeVisible();
    for (const width of [360, 375, 390, 393, 412, 430, 768, 1024, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await sections.nth(0).click();
      await expect(general).toBeVisible();
      await expect(general.locator(".admin-product-language")).toBeVisible();
      await expect.poll(() => sections.evaluateAll(buttons => buttons.every(button => button.getBoundingClientRect().height >= 44))).toBe(true);
      await noOverflow(page);
      await sections.nth(1).click();
      await expect(media).toBeVisible();
      await expect(media.locator(".admin-product-language")).toHaveCount(0);
      await expect(media.locator(".admin-photos__navigation button")).toHaveCount(2);
      await expect.poll(() => media.locator(".admin-photos__navigation button").evaluateAll(buttons => buttons.every(button => { const box = button.getBoundingClientRect(); return box.width >= 44 && box.height >= 44; }))).toBe(true);
      await noOverflow(page);
      await sections.nth(2).click();
      await expect(care.locator(".admin-product-language")).toBeVisible();
      await expect(care.locator("input").first()).toBeVisible();
      await noOverflow(page);
    }
    await card.locator(".admin-product-card__expand").click();
    await expect(card.locator(".admin-product-card__field input")).toBeVisible();
    await noOverflow(page);
    await page.goto("/admin/blog");
    const blog = page.getByTestId("admin-blog-page");
    await expect(blog.locator(".admin-blog__library")).toBeVisible();
    await blog.locator(".admin-blog__header button").first().click();
    await expect(blog.locator("fieldset.blog-editor")).toBeVisible();
    await noOverflow(page);
    await page.setViewportSize(info.project.name !== "desktop" ? { width: 390, height: 844 } : { width: 1280, height: 900 });
    await page.goto("/admin/sales");
    const metrics = page.getByTestId("sales-metrics");
    await expect(metrics.locator(".metric-card")).toHaveCount(4);
    await expect.poll(() => metrics.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(/\s+/).length)).toBe(info.project.name !== "desktop" ? 2 : 4);
    await noOverflow(page);
  });
}

// Computed-style checks exercise the real application controls; native OS popup
// appearance still needs a manual Safari/Windows check (not captured by DOM tests).
async function expectReadableSelect(page: Page, selector: string, scheme: "light" | "dark") {
  const select = page.locator(selector).first();
  await expect(select).toBeVisible();
  await expect.poll(() => select.evaluate(element => {
    function luminance(color: string) {
      const channels = color.match(/[\d.]+/g)?.map(Number) ?? [];
      const [r, g, b] = channels.slice(0, 3).map(value => {
        const s = value / 255;
        return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4;
      });
      return .2126 * r + .7152 * g + .0722 * b;
    }
    const controls = [element, ...element.querySelectorAll("option")];
    return controls.every(control => {
      const style = getComputedStyle(control);
      const channels = style.backgroundColor.match(/[\d.]+/g)?.map(Number) ?? [];
      const foreground = luminance(style.color), background = luminance(style.backgroundColor);
      return channels.length === 3 || channels[3] === 1
        ? (Math.max(foreground, background) + .05) / (Math.min(foreground, background) + .05) >= 4.5
        : false;
    });
  })).toBe(true);
  await expect(select).toHaveCSS("color-scheme", scheme);
}

for (const lang of ["en", "ar"] as const) {
  test(`native form palettes follow the page theme (${lang})`, async ({ page }, info) => {
    if (info.project.name !== "desktop") await page.setViewportSize({ width: 390, height: 844 });
    // OS preference must not invert the light storefront or the dark admin.
    await page.emulateMedia({ colorScheme: info.project.name !== "desktop" ? "dark" : "light" });
    await language(page, lang);
    await page.goto("/shop");
    await expect(page.locator(".catalog__sort-icon svg")).toBeVisible();
    await expect(page.getByTestId("placement-filter")).toHaveCount(0);
    await expectReadableSelect(page, '[data-testid="sort-select"]', "light");
    await page.locator('[data-testid="sort-select"]').selectOption("name-asc");
    await expect(page.locator('[data-testid="sort-select"]')).toHaveValue("name-asc");
    await login(page);
    await page.goto("/admin/products");
    await expectReadableSelect(page, ".product-filters__top select", "dark");
    const search = page.locator("#admin-products-search-input");
    await expect(search).toBeVisible();
    await expect(search).toHaveCSS("background-color", "rgb(32, 45, 38)");
    await expect.poll(() => search.evaluate(element => getComputedStyle(element, "::placeholder").color)).toBe("rgb(184, 196, 185)");
    await search.focus();
    await page.keyboard.press("Tab");
    await expect(page.locator(".product-filters__top select")).toBeFocused();
    await expect(page.locator(".product-filters__top select")).toHaveCSS("outline-color", "rgb(217, 189, 114)");
    await page.goto("/admin/orders");
    await expectReadableSelect(page, ".admin-order-filters select", "dark");
    await page.goto("/admin/invoices");
    await expectReadableSelect(page, ".invoice-filters select", "dark");
    await expect(page.locator('.invoice-filters input[type="date"]').first()).toHaveCSS("color-scheme", "dark");
    await page.goto("/admin/blog");
    await page.locator(".admin-blog__header button").first().click();
    await expectReadableSelect(page, ".blog-editor select", "dark");
    await noOverflow(page);
  });
}
