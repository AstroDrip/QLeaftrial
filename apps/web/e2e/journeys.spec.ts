import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { matchesLight } from "../../api/src/lib/light-filter";

// Customer and admin journeys from the brief, against the test API (apps/api/scripts/e2e-server.ts): its own
// throwaway database, test-only admin password, fake email that hangs like a slow provider, in-memory photo storage.
// Journeys 3-9 are in category-rail.spec.ts and product-photos.spec.ts; 15 is also covered by mobile-overflow.spec.ts.
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "taimuomar"; // the local development seed's test password
const overlapAudit = readFileSync(join(__dirname, "../../../scripts/overlap-audit.js"), "utf8");
const KNOWN_LAYERS = /site-header x main-content|home-stage/;

const listAnswer = (page: Page, has = "") => page.waitForResponse((response) => /\/api\/v1\/products\?/.test(response.url()) && response.url().includes(has) && response.ok());
const cardNames = (page: Page) => page.locator("[data-testid=product-grid] .product-card__name").allTextContents();

async function adminRequest(request: APIRequestContext) {
  const login = await request.post("/api/v1/auth/login", { data: { password: ADMIN_PASSWORD } });
  expect(login.ok()).toBe(true);
  return request;
}

async function audit(page: Page) {
  const found = await page.evaluate((source) => { console.table = () => undefined; return (0, eval)(source) as string[]; }, overlapAudit);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  return { overlaps: found.filter((entry) => !KNOWN_LAYERS.test(entry)), overflow };
}

/** Checkout with one test plant in the cart, the delivery spot chosen on the map and the contact details typed. */
async function readyCheckout(page: Page, request: APIRequestContext, phone: string) {
  const plant = await (await request.get("/api/v1/products/e2e-plant-004")).json();
  await page.addInitScript((item) => {
    if (sessionStorage.getItem("cart-seeded")) return;
    localStorage.setItem("qleaves-cart", JSON.stringify({ state: { items: [item] }, version: 0 }));
    sessionStorage.setItem("cart-seeded", "1");
  }, { id: plant.id, slug: plant.slug, name: plant.name, priceQar: plant.priceQar, image: plant.image, quantity: 1 });
  await page.goto("/checkout");
  await page.locator("[data-testid=location-picker]").scrollIntoViewIfNeeded();
  await page.waitForSelector(".qatar-map[data-state=ready]", { timeout: 45_000 });
  const search = page.locator("[data-testid=location-picker] input[role=combobox]");
  await search.click();
  await search.pressSequentially("Lusail", { delay: 25 });
  await page.waitForSelector(".location-picker__results li");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".location-picker__selected", { timeout: 15_000 });
 await page.waitForTimeout(1500);

  await page.locator(".location-picker__optional-details summary").click();

  const fields = page.locator(".location-picker__field input");
  await expect(fields.nth(1)).toBeVisible();
  await fields.nth(1).fill("69");
  await fields.nth(3).fill("21");
  await page.click(".location-picker__confirm-button");
  await page.fill("input[name=name]", "Journey Test");
  await page.fill("input[name=phone]", phone.slice(-8));
  await page.fill("input[name=email]", "journey@example.test");
}

async function ordersFor(request: APIRequestContext, phone: string) {
  const admin = await adminRequest(request);
  const answer = await admin.get(`/api/v1/admin/orders?page=1&tab=PENDING&q=${encodeURIComponent(phone)}`);
  return (await answer.json()).items as Array<{ id: string; orderNumber: string; invoiceToken: string; notifications?: Array<{ status: string; lastErrorCode: string | null }> }>;
}

const uniquePhone = () => `+9745${String(Date.now()).slice(-7)}`;

test.describe("storefront without a working API", () => {
  test("1. the homepage shows categories and plants at once while the API is slow", async ({ page }) => {
    await page.route("**/api/**", async (route) => { await new Promise((resolve) => setTimeout(resolve, 15_000)); await route.continue().catch(() => undefined); });
    const started = Date.now();
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".product-card").first()).toBeVisible({ timeout: 4_000 });
    await expect(page.locator(".home-categories li").first()).toBeVisible();
    expect(Date.now() - started).toBeLessThan(4_000);
  });

  test("2. the homepage still works when the API fails", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/api/**", (route) => route.fulfill({ status: 503, json: { error: { code: "DATABASE_UNAVAILABLE", message: "down" } } }));
    await page.goto("/");
    await expect(page.locator(".product-card").first()).toBeVisible();
    await expect(page.locator(".home-categories li").first()).toBeVisible();
    await expect(page.locator("body")).not.toContainText(/DATABASE_UNAVAILABLE|503|req_/);
    expect(errors).toEqual([]);
  });
});

test.describe("catalogue", () => {
  test("SEO metadata distinguishes home, category, pagination and product routes", async ({ page, request }) => {
    const initial = await request.get("/plants/e2e-care-fern", { headers: { Accept: "text/html" } });
    expect(initial.ok()).toBe(true);
    expect(await initial.text()).not.toMatch(/<link[^>]*rel=["']canonical["']/i);

    await page.goto("/");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://qleaves.qa/");
    await expect(page.locator('head script[type="application/ld+json"]')).toHaveCount(1);
    await expect(page).toHaveTitle("Indoor & Outdoor Plants in Qatar | QLeaves");

    await page.goto("/shop?category=indoor&page=2");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://qleaves.qa/shop?category=indoor&page=2");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");
    await expect(page.getByTestId("prev-page")).toHaveAttribute("href", "/shop?category=indoor");

    await page.goto("/shop?category=indoor&sort=price-asc");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, follow");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://qleaves.qa/shop?category=indoor");

    const productReviewRequests: string[] = [];
    page.on("request", req => {
      if (new URL(req.url()).pathname.startsWith("/api/v1/reviews/product/")) productReviewRequests.push(req.url());
    });
    await page.goto("/plants/e2e-care-fern");
    await expect(page.getByTestId("product-name")).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://qleaves.qa/plants/e2e-care-fern");
    await expect(page.locator('meta[property="og:type"]')).toHaveAttribute("content", "product");
    await expect(page.locator('head script[type="application/ld+json"]')).toHaveCount(1);
    const data = JSON.parse((await page.locator('head script[type="application/ld+json"]').textContent()) ?? "[]");
    expect(data.map((item: { "@type": string }) => item["@type"])).toEqual(["Product", "BreadcrumbList"]);
    expect(data[0].url).toBe("https://qleaves.qa/plants/e2e-care-fern");
    // Customer Stories remain on the homepage; product pages have no dedicated review feature.
    expect(data[0]).not.toHaveProperty("aggregateRating");
    expect(data[0]).not.toHaveProperty("review");
    await expect(page.locator("#product-reviews-heading, .product-detail__reviews")).toHaveCount(0);
    expect(productReviewRequests).toEqual([]);
  });
  test("Arabic language URLs preserve filters and reciprocal metadata", async ({ page }) => {
    await page.goto("/shop?category=indoor&page=2&lang=ar");
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://qleaves.qa/shop?category=indoor&page=2&lang=ar");
    await expect(page.locator('link[hreflang="en-QA"]')).toHaveAttribute("href", "https://qleaves.qa/shop?category=indoor&page=2");
    await expect(page.getByTestId("prev-page")).toHaveAttribute("href", "/shop?category=indoor&lang=ar");
    await page.getByTestId("prev-page").click();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://qleaves.qa/shop?category=indoor&lang=ar");
    await page.goto("/plants/e2e-care-fern?lang=ar");
    await expect(page.getByTestId("product-name")).toHaveText("سرخس العناية للاختبار");
    await expect(page.locator('link[hreflang="en-QA"]')).toHaveAttribute("href", "https://qleaves.qa/plants/e2e-care-fern");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://qleaves.qa/plants/e2e-care-fern?lang=ar");
    if (!(await page.getByTestId("language-toggle").isVisible())) await page.locator(".site-header__menu").click();
    const historyLength = await page.evaluate(() => history.length);
    await page.getByTestId("language-toggle").click();
    await expect(page).toHaveURL(/\/plants\/e2e-care-fern$/);
    await expect.poll(() => page.evaluate(() => history.length)).toBe(historyLength + 1);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator('link[hreflang="ar-QA"]')).toHaveAttribute("href", "https://qleaves.qa/plants/e2e-care-fern?lang=ar");
    // Three distinct history traversals, not retries: every cycle must restore its complete state.
    for (let traversal = 0; traversal < 3; traversal++) {
      await page.goBack();
      await expect(page).toHaveURL(/\/plants\/e2e-care-fern\?lang=ar$/);
      await expect(page.locator("html")).toHaveAttribute("lang", "ar");
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      await expect(page.getByTestId("product-name")).toHaveText("سرخس العناية للاختبار");
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://qleaves.qa/plants/e2e-care-fern?lang=ar");
      await page.goForward();
      await expect(page).toHaveURL(/\/plants\/e2e-care-fern$/);
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://qleaves.qa/plants/e2e-care-fern");
      await expect.poll(() => page.evaluate(() => localStorage.getItem("qleaves-language"))).toBe("en");
      await expect.poll(() => page.evaluate(() => history.length)).toBe(historyLength + 1);
    }
  });
  test("10. Plant Care shows each filled-in item with its icon, in English and Arabic, and leaves out empty ones", async ({ page }) => {
    await page.goto("/plants/e2e-care-fern");
    const care = page.getByTestId("plant-care");
    await expect(care.getByRole("heading", { name: "Plant care" })).toBeVisible();
    await expect(care.locator(".plant-care__item")).toHaveCount(7);
    await expect(care.locator(".plant-care__icon svg")).toHaveCount(7);
    await expect(care).toContainText("Likes humid air");
    await expect(care).toContainText("18 to 28 °C");

    await page.goto("/plants/e2e-plant-002");
    await expect(page.getByTestId("plant-care").locator(".plant-care__item dt")).toHaveText(["Light", "Care", "Placement"]);

    await page.evaluate(() => localStorage.setItem("qleaves-language", "ar"));
    await page.goto("/plants/e2e-care-fern");
    await expect(page.getByTestId("plant-care")).toContainText("يحب الهواء الرطب");
    await expect(page.getByTestId("plant-care").getByRole("heading", { name: "العناية بالنبات" })).toBeVisible();
  });

  test("11. outdoor and large plants: filters, heights on cards, size and delivery facts", async ({ page }) => {
    const answer = listAnswer(page);
    await page.goto("/shop?category=outdoor&size=large");
    const items = (await (await answer).json()).items as Array<{ slug: string; heightCm: number; category: string }>;
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((item) => item.heightCm >= 120 && item.category === "trees")).toBe(true);
    await expect(page.getByTestId("size-filter")).toHaveValue("large");
    await expect(page.locator(".product-card__size").first()).toContainText(/About \d+ cm tall/);
    expect(items.map((item) => item.slug)).toContain("e2e-outdoor-palm");

    await page.goto("/plants/e2e-outdoor-palm");
    const facts = page.locator(".product-detail__facts");
    await expect(facts.locator("[data-fact=height]")).toContainText("About 150 cm with the pot");
    await expect(facts.locator("[data-fact=pot]")).toContainText("Not included");
    await expect(facts.locator("[data-fact=handling]")).toContainText("Delivered upright by two people");
  });

  test("header suggestions start at one character and never navigate to an old selection", async ({ page }) => {
    await page.goto("/shop");
    const headerSearch = page.locator(".header-search");
    await headerSearch.getByRole("button", { name: "Search plants" }).click();
    const field = headerSearch.getByRole("combobox", { name: "Search plants" });
    const first = page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname === "/api/v1/products" && url.searchParams.get("q") === "E" && response.ok();
    });
    await field.fill("E");
    await first;
    await expect(headerSearch.getByRole("option").first()).toBeVisible();
    await field.press("ArrowDown");
    await expect(field).toHaveAttribute("aria-activedescendant", /.+/);
    await field.fill("E2E Care Fern");
    // The old highlighted suggestion must not be submitted while the new term is debouncing.
    await field.press("Enter");
    await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe("E2E Care Fern");
    await expect(page).toHaveURL(/\/shop\?/);
  });

  test("12. search and filters narrow the plants", async ({ page }) => {
    let answer = listAnswer(page);
    await page.goto("/shop");
    await answer;
    answer = listAnswer(page, "q=E2E");
    await page.getByTestId("search-input").fill("E2E Plant 01");
    await page.getByTestId("search-submit").click();
    const found = (await (await answer).json()).items as Array<{ name: string }>;
    expect(found.length).toBeGreaterThan(0);
    // The ten "E2E Plant 01x" plants are all found.
    const names = found.map((item) => item.name);
    for (let n = 10; n <= 19; n += 1) expect(names).toContain(`E2E Plant 0${n}`);
    await expect.poll(async () => (await cardNames(page))[0]).toBe(found[0].name);

    // Clearing shows the full list again (already loaded, so answered from memory).
    await page.getByTestId("clear-filters").click();
    await expect(page.getByTestId("search-input")).toHaveValue("");
    answer = listAnswer(page, "light=Direct");
    await page.getByTestId("light-filter").selectOption("Direct sun");
    const sunny = (await (await answer).json()).items as Array<{ light: string }>;
    expect(sunny.length).toBeGreaterThan(0);
    expect(sunny.every((item) => matchesLight(item.light, "Direct sun"))).toBe(true);
    // Existing catalogue descriptions remain unchanged, including the older Full sun wording.
    expect(sunny.some((item) => item.light === "Full sun")).toBe(true);
    await expect(page).toHaveURL(/light=Direct\+sun|light=Direct%20sun/);
  });

  test("13. customers can go to pages 2, 3 and 4", async ({ page }) => {
    let answer = listAnswer(page);
    await page.goto("/shop");
    await answer;
    const seen = new Set<string>();
    seen.add((await cardNames(page)).join("|"));
    for (const target of [2, 3, 4]) {
      answer = listAnswer(page);
      await page.getByTestId("pagination").getByRole("link", { name: String(target), exact: true }).click();
      const body = await (await answer).json();
      expect(body.page).toBe(target);
      await expect(page).toHaveURL(new RegExp(`page=${target}`));
      await expect(page.getByTestId("pagination").getByRole("link", { name: String(target), exact: true })).toHaveAttribute("aria-current", "page");
      await expect.poll(async () => (await cardNames(page))[0]).toBe(body.items[0].name);
      seen.add((await cardNames(page)).join("|"));
    }
    expect(seen.size).toBe(4);
  });

  test("touch pagination works across consecutive pages without card overlays", async ({ page }, info) => {
    test.skip(info.project.name !== "phone", "Real touch sequence belongs to the touch project");
    let answer = listAnswer(page);
    await page.goto("/shop");
    await answer;
    for (const target of [2, 3, 4]) {
      answer = listAnswer(page, `page=${target}`);
      await page.getByTestId("pagination").getByRole("link", { name: String(target), exact: true }).tap();
      const body = await (await answer).json();
      expect(body.page).toBe(target);
      await expect(page.getByTestId("pagination").getByRole("link", { name: String(target), exact: true })).toHaveAttribute("aria-current", "page");
      await expect.poll(async () => (await cardNames(page))[0]).toBe(body.items[0].name);
      await expect(page.locator(".product-card[data-details-open]")).toHaveCount(0);
    }
  });
  test("14. pagination keeps the filter", async ({ page }) => {
    let answer = listAnswer(page);
    await page.goto("/shop?category=indoor");
    const first = await (await answer).json();
    expect(first.totalPages).toBeGreaterThan(1);
    answer = listAnswer(page);
    await expect(page.getByTestId("next-page")).toHaveAttribute("href", "/shop?category=indoor&page=2");
    await page.getByTestId("next-page").click();
    const second = await (await answer).json();
    expect(second.page).toBe(2);
    expect(second.items.every((item: { category: string }) => ["indoor-premium", "office-plants", "gift-plants", "hanging-plants-succulents", "rare-exotic-plants"].includes(item.category))).toBe(true);
    await expect(page).toHaveURL(/category=indoor.*page=2|page=2.*category=indoor/);
  });

  test("15. Arabic pages have no overlaps, clipping or sideways scrolling", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("qleaves-language", "ar"));
    for (const path of ["/shop?category=outdoor", "/plants/e2e-outdoor-palm", "/plants/e2e-care-fern", "/about"]) {
      await page.goto(path);
      await page.waitForLoadState("load");
      await page.waitForTimeout(1500);
      expect(await audit(page), path).toEqual({ overlaps: [], overflow: 0 });
    }
  });
});

test.describe("checkout", () => {
  test("reseller checkout accepts a priced plant without inventory and staff can complete it", async ({ page, request }) => {
    test.setTimeout(90_000);
    const phone = uniquePhone();
    await readyCheckout(page, request, phone);
    await page.click("button[type=submit]");
    await page.waitForURL(/\/order\//);
    const [order] = await ordersFor(request, phone);
    const admin = await adminRequest(page.request);
    await page.goto("/admin/orders");
    const card = page.getByTestId(`order-${order.orderNumber}`);
    await expect(card).toContainText("+ delivery");
    const fee = await admin.patch(`/api/v1/admin/orders/${order.id}/delivery-fee`, { data: { deliveryFeeQar: 15 } });
    expect(fee.ok()).toBe(true);
    await page.reload();
    await card.getByRole("button", { name: "Accept", exact: true }).click();
    await expect.poll(async () => (await (await admin.get(`/api/v1/admin/orders/${order.id}`)).json()).status).toBe("CONFIRMED");
    await page.getByRole("tab", { name: /Confirmed/ }).click();
    await expect(card.getByRole("button", { name: "Back to Pending" })).toBeVisible();
    const payment = card.getByRole("button", { name: /Payment status.*Not paid/i });
    await payment.click();
    await expect(card.getByRole("button", { name: /Payment status.*: Paid$/i })).toHaveAttribute("aria-pressed", "true");
    await card.getByRole("button", { name: "Mark delivered" }).click();
    await expect.poll(async () => (await (await admin.get(`/api/v1/admin/orders/${order.id}`)).json()).status).toBe("DELIVERED");
    await page.getByRole("tab", { name: /Delivered/ }).click();
    await expect(card).toBeVisible();
    const saved = await (await admin.get(`/api/v1/admin/orders/${order.id}`)).json();
    expect(saved).toMatchObject({ status: "DELIVERED", paymentStatus: "PAID", deliveryFeeQar: 15, deliveryChargePending: false });
    expect(saved.items).toHaveLength(1);
    expect(saved.items[0].quantity).toBe(1);
  });

  test("Fawran waits for the final delivery charge and admin confirmation", async ({ page, request }) => {
    test.setTimeout(90_000);
    const phone = uniquePhone();
    await readyCheckout(page, request, phone);
    await page.getByRole("radio", { name: "Account Transfer" }).check();
    await expect(page.getByText(/wait for the shop to confirm the final amount/i)).toBeVisible();
    await expect(page.getByText("fixture-only")).toHaveCount(0);
    await page.click("button[type=submit]");
    await page.waitForURL(/\/order\//);
    await expect(page.getByText(/wait until your final order amount is confirmed/i)).toBeVisible();
    const [order] = await ordersFor(request, phone);
    const admin = await adminRequest(page.request);
    await page.goto("/admin/orders");
    const card = page.getByTestId(`order-${order.orderNumber}`);
    await expect(card.getByRole("button", { name: /Payment status.*Not paid/i })).toBeDisabled();
    const fee = await admin.patch(`/api/v1/admin/orders/${order.id}/delivery-fee`, { data: { deliveryFeeQar: 15 } });
    expect(fee.ok()).toBe(true);
    await page.reload();
    await card.getByRole("button", { name: /Payment status.*Not paid/i }).click();
    await expect(card.getByText(/Verified by/)).toBeVisible();
    expect((await (await admin.get(`/api/v1/admin/orders/${order.id}`)).json()).status).toBe("PENDING");
    await page.setViewportSize({ width: 320, height: 900 });
    await page.evaluate(() => localStorage.setItem("qleaves-language", "ar"));
    await page.reload();
    await expect(card).toContainText("تم التحقق بواسطة");
    expect(await card.locator(".admin-order-card__total").evaluate((total) => total.scrollWidth - total.clientWidth)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  });

  test("16 and 17. a dropped answer: the order is recovered after a refresh, once", async ({ page, request }) => {
    const phone = uniquePhone();
    await readyCheckout(page, request, phone);
    let calls = 0;
    await page.route("**/api/v1/orders", async (route) => {
      calls += 1;
      if (calls === 1) { await route.fetch(); await route.abort("connectionreset"); return; } // saved on the server, answer lost
      await route.continue();
    });
    await page.click("button[type=submit]");
    await page.waitForSelector("[data-testid=order-submission]", { timeout: 10_000 });
    await page.reload();
    await page.waitForURL(/\/order\//, { timeout: 30_000 });
    const orders = await ordersFor(request, phone);
    expect(orders).toHaveLength(1);
    expect(page.url()).toContain(orders[0].orderNumber);
    expect(calls).toBeGreaterThanOrEqual(2);
  });

  test("18. a slow email does not hold up checkout", async ({ page, request }) => {
    const phone = uniquePhone();
    await readyCheckout(page, request, phone);
    const started = Date.now();
    await page.click("button[type=submit]");
    await page.waitForURL(/\/order\//, { timeout: 10_000 });
    expect(Date.now() - started).toBeLessThan(4_000); // the email provider hangs for the server's full 5 s timeout
    await expect.poll(async () => (await ordersFor(request, phone))[0]?.notifications?.some((n) => n.lastErrorCode === "TIMEOUT"), { timeout: 20_000 }).toBe(true);
  });

  test("19. a public invoice opens only with its signed link", async ({ page, request }) => {
    const admin = await adminRequest(request);
    const order = (await (await admin.get("/api/v1/admin/orders?page=1&tab=PENDING")).json()).items[0] as { orderNumber: string; invoiceToken: string; customerName: string };
    await page.goto(`/invoice/${order.orderNumber}?token=${order.invoiceToken}`);
    await expect(page.locator("body")).toContainText(order.customerName);
    await page.goto(`/invoice/${order.orderNumber}?token=not-the-token`);
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.locator("body")).not.toContainText(order.customerName);
    await page.goto(`/invoice/${order.orderNumber}`);
    await expect(page.locator("body")).not.toContainText(order.customerName);
  });
});

test.describe("admin", () => {
  test.beforeEach(async ({ page }) => { await adminRequest(page.request); });

  test("admin filters stay within the viewport at every requested width in English and Arabic", async ({ page }, info) => {
    test.setTimeout(150_000);
    const widths = info.project.name === "phone" ? [320, 375, 390, 430, 768] : [1024, 1280, 1440, 1600, 1920];
    for (const language of ["en", "ar"] as const) {
      await page.goto("/admin/orders");
      await page.evaluate((value) => localStorage.setItem("qleaves-language", value), language);
      for (const [path, filter] of [["orders", ".admin-order-filters"], ["products", ".product-filters"], ["invoices", ".invoice-filters"]]) {
        await page.goto(`/admin/${path}`);
        await expect(page.locator("html")).toHaveAttribute("lang", language);
        const controls = page.locator(filter);
        await expect(controls).toBeVisible();
        if (path === "products") {
          await controls.locator('[aria-controls="product-filter-options"]').click();
          await expect(controls.locator("#product-filter-options")).toBeVisible();
        }
        for (const width of widths) {
          await page.setViewportSize({ width, height: 900 });
          const overflow = await controls.evaluate((element) => {
            const viewport = document.documentElement.clientWidth;
            return Math.max(0, ...[element, ...element.querySelectorAll("input, select, button")].map((control) => {
              const { left, right } = control.getBoundingClientRect();
              return Math.max(-left, right - viewport);
            }));
          });
          expect(overflow, `${path}, ${language}, ${width}px`).toBeLessThanOrEqual(1);
          if (width === 390 || width === 1440) await controls.screenshot({ path: info.outputPath(`${path}-${language}-${width}.png`) });
        }
      }
    }
  });

  test("finds invoices by invoice number and prints selected Arabic invoices on separate A4 pages", async ({ page }, info) => {
    await page.goto("/admin/invoices");
    const firstNumber = (await page.locator(".invoice-row__number span").first().textContent())!.trim();
    await page.getByRole("searchbox", { name: "Search invoices" }).fill(firstNumber);
    await expect(page.locator(".invoice-row")).toHaveCount(1);
    await page.getByRole("searchbox", { name: "Search invoices" }).clear();
    await page.getByLabel("Grouping").selectOption("week");
    await expect(page.getByRole("heading", { name: /Mon.*–.*Sun/ }).first()).toBeVisible();
    const selection = page.locator(".invoice-row input[type=checkbox]");
    await selection.nth(0).check();
    await selection.nth(1).check();
    await page.getByRole("button", { name: "Preview selected invoices (2)" }).click();
    await expect(page.getByTestId("invoice")).toHaveCount(2);
    await page.evaluate(() => window.localStorage.setItem("qleaves-language", "ar"));
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await selection.nth(0).check();
    await selection.nth(1).check();
    await page.getByRole("button", { name: /معاينة الفواتير المحددة/ }).click();
    await expect(page.getByTestId("invoice").first()).toHaveAttribute("dir", "rtl");
    const pdf = await page.pdf({ path: info.outputPath("selected-arabic-invoices.pdf"), format: "A4", printBackground: true, preferCSSPageSize: true });
    expect(pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g)).toHaveLength(2);
  });

  test("admin new plant draft guards navigation without saving", async ({ page }) => {
    await page.goto("/admin/products");
    await page.getByRole("button", { name: "+ New plant" }).click();
    await page.getByLabel("Name", { exact: true }).fill("Unfinished test plant");
    const orders = page.getByRole("navigation", { name: "Admin navigation" }).getByRole("link", { name: /Orders/ });
    const openOrders = async () => {
      const menu = page.getByRole("button", { name: "Open admin navigation" });
      if (await menu.isVisible() && await menu.getAttribute("aria-expanded") !== "true") {
        await menu.click();
        await expect(menu).toHaveAttribute("aria-expanded", "true");
      }
      await orders.click();
    };
    await openOrders();
    const warning = page.getByRole("alertdialog", { name: "Unsaved new plant" });
    await expect(warning).toBeVisible();
    await warning.getByRole("button", { name: "Keep editing" }).click();
    await expect(warning).toBeHidden();
    await expect(page).toHaveURL(/\/admin\/products$/);
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Unfinished test plant");
    await openOrders();
    await expect(warning).toBeVisible();
    await warning.getByRole("button", { name: "Discard changes" }).click();
    await expect(page).toHaveURL(/\/admin\/orders$/);
  });

  test("admin saves visible priority and non-destructive photo framing", async ({ page }, info) => {
    test.setTimeout(90_000);
    const response = await page.request.get("/api/v1/products/e2e-care-fern");
    expect(response.ok()).toBe(true);
    const before = await response.json();
    const assignmentUrl = `/api/v1/admin/product-category/${before.id}`;
    const original = await (await page.request.get(assignmentUrl)).json();
    const urls = before.media.map((media: { url: string }) => media.url);
    const photoKey = before.media[0].photoKey;
    const framingUrl = `/api/v1/admin/products/${before.id}/photos/${encodeURIComponent(photoKey)}/framing`;
    try {
      await page.goto("/admin/products");
      await page.locator("#admin-products-search-input").fill("E2E Care Fern");
      const card = page.locator(".admin-product-card").filter({ has: page.getByRole("heading", { name: "E2E Care Fern", exact: true }) });
      await expect(card).toHaveCount(1);
      const category = card.locator(".admin-product-category-quick");
      await expect(category.locator(".admin-priority-summary")).toContainText(`Order: ${original.sortOrder === 0 ? "Auto (0)" : original.sortOrder}`);
      await category.locator("summary").click();
      const order = category.getByLabel("Display order", { exact: true });
      await expect(order).toBeEnabled();
      await order.fill("0");
      await category.getByRole("button", { name: "Save category" }).click();
      await expect(card.getByText("Category and order saved")).toBeVisible();
      await expect(category).not.toHaveAttribute("open", "");
      await expect(category.locator(".admin-priority-summary")).toContainText("Auto (0)");
      await card.getByRole("button", { name: "Manage photos for E2E Care Fern" }).click();
      await card.getByRole("button", { name: "Adjust card photo" }).click();
      const editor = card.locator(".photo-framing");
      await expect(editor.getByRole("button", { name: "Save framing" })).toBeEnabled();
      if (info.project.name === "phone") await expect(editor.getByRole("button", { name: "Zoom in" })).toBeHidden();
      else await expect(editor.getByRole("button", { name: "Zoom in" })).toBeVisible();
      const layoutProblems = await editor.evaluate(root => {
        const bounds = root.getBoundingClientRect();
        const buttons = [...root.querySelectorAll("button")].map(button => button.getBoundingClientRect()).filter(box => box.width && box.height);
        const problems: string[] = [];
        if (document.documentElement.scrollWidth > innerWidth + 1) problems.push("page overflow");
        for (const [index, box] of buttons.entries()) {
          if (box.left < bounds.left - 1 || box.right > bounds.right + 1) problems.push(`button ${index} outside editor`);
          for (const other of buttons.slice(index + 1)) if (Math.min(box.right, other.right) - Math.max(box.left, other.left) > 1 && Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top) > 1) problems.push("overlapping buttons");
        }
        const cropper = root.querySelector(".photo-framing__cropper")!.getBoundingClientRect();
        const preview = root.querySelector(".photo-framing__preview")!.getBoundingClientRect();
        if (cropper.bottom > preview.top + 1) problems.push("preview overlaps cropper");
        return problems;
      });
      expect(layoutProblems).toEqual([]);
      const cropPreview = editor.locator(".photo-framing__preview img");
      // The replacement journey shares this synthetic product across projects. Its original
      // image is portrait (480x640); the replacement is square (640x640). Full-photo fit
      // must preserve either aspect ratio, not hard-code the original portrait width.
      await expect.poll(() => cropPreview.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      const dimensions = await cropPreview.evaluate(image => {
        const photo = image as HTMLImageElement;
        return { width: photo.naturalWidth, height: photo.naturalHeight };
      });
      expect(dimensions).toEqual({ width: before.media[0].width, height: before.media[0].height });
      expect(["480x640", "640x640"]).toContain(`${dimensions.width}x${dimensions.height}`);
      const side = Math.max(dimensions.width, dimensions.height);
      const fullWidth = 100 * dimensions.width / side;
      const fullHeight = 100 * dimensions.height / side;
      const cropWidth = () => cropPreview.evaluate(image => image.style.width);
      const cropHeight = () => cropPreview.evaluate(image => image.style.height);
      const expectFullFit = async () => {
        // Compare both percentage axes, with a small allowance for subpixel rounding.
        await expect.poll(async () => Math.abs(parseFloat(await cropWidth()) - fullWidth)).toBeLessThan(0.1);
        await expect.poll(async () => Math.abs(parseFloat(await cropHeight()) - fullHeight)).toBeLessThan(0.1);
      };
      if (info.project.name !== "phone") {
        await editor.getByRole("button", { name: "Zoom in" }).click();
        await expect.poll(async () => parseFloat(await cropWidth())).toBeGreaterThan(fullWidth + 0.1);
      }
      if (info.project.name === "phone") {
        const boundary = editor.locator(".photo-framing__cropper");
        await boundary.scrollIntoViewIfNeeded();
        const box = (await boundary.boundingBox())!;
        const x = box.x + box.width / 2, y = box.y + box.height / 2;
        const initialWidth = await cropWidth();
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x - 25, y }, { x: x + 25, y }] });
        for (let distance = 30; distance <= 65; distance += 5) {
          await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x - distance, y }, { x: x + distance, y }] });
        }
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await expect.poll(cropWidth).not.toEqual(initialWidth);
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x - 80, y }, { x: x + 80, y }] });
        for (let distance = 75; distance >= 15; distance -= 5) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x - distance, y }, { x: x + distance, y }] });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await expectFullFit();
        await cdp.detach();
      } else {
        const stencil = editor.locator(".advanced-cropper-rectangle-stencil__draggable-area");
        await stencil.scrollIntoViewIfNeeded();
        const box = (await stencil.boundingBox())!;
        const initialPosition = await cropPreview.evaluate(image => image.style.left);
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width / 2 - 50, box.y + box.height / 2, { steps: 16 });
        await page.mouse.up();
        await expect.poll(() => cropPreview.evaluate(image => image.style.left)).not.toEqual(initialPosition);
        for (let step = 0; step < 12; step++) await editor.getByRole("button", { name: "Zoom out" }).click();
        await expectFullFit();
      }
      await editor.getByRole("button", { name: "Save framing" }).click();
      await expect(card.getByText("Framing saved")).toBeVisible();
      const after = await (await page.request.get("/api/v1/products/e2e-care-fern")).json();
      expect(after.media.map((media: { url: string }) => media.url)).toEqual(urls);
      expect(after.media[0].catalogueCrop).toBeTruthy();
      await card.getByRole("button", { name: "Adjust card photo" }).click();
      await expect(editor.getByRole("button", { name: "Save framing" })).toBeEnabled();
      const savedCrop = JSON.parse(after.media[0].catalogueCrop);
      expect(savedCrop.width * dimensions.width).toBeCloseTo(side, 0);
      expect(savedCrop.height * dimensions.height).toBeCloseTo(side, 0);
      expect((savedCrop.x + savedCrop.width / 2) * dimensions.width).toBeCloseTo(dimensions.width / 2, 0);
      expect((savedCrop.y + savedCrop.height / 2) * dimensions.height).toBeCloseTo(dimensions.height / 2, 0);
      const preview = editor.locator(".photo-framing__preview img");
      await expect(preview).toHaveCSS("position", "absolute");
      // Resizing/reopening must not silently commit a different selection.
      await page.setViewportSize({ width: 720, height: 900 });
      await editor.getByRole("button", { name: "Save framing" }).click();
      await expect(editor).toHaveCount(0);
      const reopened = await (await page.request.get("/api/v1/products/e2e-care-fern")).json();
      expect(JSON.parse(reopened.media[0].catalogueCrop)).toEqual(savedCrop);
      await card.getByRole("button", { name: "Adjust card photo" }).click();
      await expect(editor.getByRole("button", { name: "Save framing" })).toBeEnabled();
      await editor.getByRole("button", { name: "Reset to full photo" }).click();
      await editor.getByRole("button", { name: "Cancel", exact: true }).click();
      const cancelled = await (await page.request.get("/api/v1/products/e2e-care-fern")).json();
      expect(cancelled.media[0].catalogueCrop).toEqual(reopened.media[0].catalogueCrop);
      await card.getByRole("button", { name: "Adjust card photo" }).click();
      await editor.getByRole("button", { name: "Reset to full photo" }).click();
      await expect(editor.getByRole("button", { name: "Save framing" })).toBeEnabled();
      await editor.getByRole("button", { name: "Save framing" }).click();
      await expect(editor).toHaveCount(0);
      const reset = await (await page.request.get("/api/v1/products/e2e-care-fern")).json();
      expect(reset.media.map((media: { url: string }) => media.url)).toEqual(urls);
      expect(reset.media[0].catalogueCrop).toBeNull();
    } finally {
      // Restore fixture placement and framing, so the test does not influence later journeys.
      if (original) expect((await page.request.put(assignmentUrl, { data: { slug: original.slug, ownerPriority: original.ownerPriority, sortOrder: original.sortOrder } })).ok()).toBe(true);
      const current = await (await page.request.get("/api/v1/products/e2e-care-fern")).json();
      const expectedCrop = current.media[0].catalogueCrop ?? null;
      const savedCrop = before.media[0].catalogueCrop ?? null;
      if (expectedCrop !== savedCrop) expect((await page.request.patch(framingUrl, { data: { crop: savedCrop ? JSON.parse(savedCrop) : null, expectedCrop } })).ok()).toBe(true);
    }
  });

  test("20. editing a product and replacing its photo reach the shop", async ({ page, request }) => {
    test.setTimeout(90_000);
    await page.goto("/admin/products");
    await page.locator("#admin-products-search-input").fill("E2E Care Fern");
    const card = page.locator(".admin-product-card").filter({ hasText: "E2E Care Fern" });
    await expect(card).toHaveCount(1);
    await card.locator(".admin-product-card__expand").click();
    await card.getByRole("spinbutton", { name: /price/i }).fill("90");
    await card.getByRole("spinbutton", { name: /price/i }).blur();
    await expect(card.locator(".admin-product-save-status")).toContainText(/Saved/i, { timeout: 10_000 });

    const before = await (await request.get("/api/v1/products/e2e-care-fern")).json();
    const originalUrls = before.media.map((media: { url: string }) => media.url);
    await card.getByRole("button", { name: "Media", exact: true }).click();
    expect(originalUrls.length).toBeGreaterThan(0);
    // Register before file selection: hashing/resizing can start after the change event returns.
    const replacement = page.waitForResponse(response => response.request().method() === "PUT" && /\/api\/v1\/admin\/products\/[^/]+\/photos\/[^/?]+$/.test(new URL(response.url()).pathname), { timeout: 45_000 });
    const photo = join(__dirname, "../public/media/plants/agave-640.webp");
    await card.locator('input[type=file][aria-label$=": Replace"]').setInputFiles(photo);
    const replaced = await replacement;
    expect(replaced.ok(), replaced.ok() ? "Photo replacement" : `Photo replacement ${replaced.status()}: ${await replaced.text()}`).toBe(true);
    const replacementBody = replaced.request().postDataJSON();
    expect(replacementBody.imageDataUrl).toBeUndefined();
    expect(replacementBody.stagedImages.map((image: { purpose: string }) => image.purpose).sort()).toEqual(["catalog", "detail"]);
    await expect(card.locator(".admin-photos__status")).toHaveCount(0, { timeout: 30_000 });
    expect(await card.locator(".admin-photos__error").allTextContents()).toEqual([]);

    const liveResponse = await request.get("/api/v1/products/e2e-care-fern", { headers: { "Cache-Control": "no-cache" } });
    expect(liveResponse.ok()).toBe(true);
    const live = await liveResponse.json();
    expect(live.id).toBe(before.id);
    expect(live.priceQar).toBe(90);
    expect(live.media).toHaveLength(2);
    expect(live.media.every((media: { url: string }) => media.url.includes("/storage/v1/object/public/") && !originalUrls.includes(media.url))).toBe(true);
    await page.goto("/plants/e2e-care-fern");
    await expect(page.locator(".product-detail__media img").first()).toHaveAttribute("src", /\/storage\/v1\/object\/public\//);
  });

  test("adds the first photo to an existing photo-free product", async ({ page, request }, info) => {
    test.setTimeout(90_000);
    const slug = `e2e-no-photo-${info.project.name}`;
    const name = `E2E No Photo ${info.project.name}`;
    const before = await (await request.get(`/api/v1/products/${slug}`)).json();
    expect(before.image).toBeNull();
    expect(before.media).toEqual([]);
    await page.goto("/admin/products");
    await page.locator("#admin-products-search-input").fill(name);
    const card = page.locator(".admin-product-card").filter({ hasText: name });
    await expect(card).toHaveCount(1);
    await card.getByRole("button", { name: `Manage photos for ${name}` }).click();
    const adds = card.getByRole("button", { name: `Add photo (${name})` });
    await expect(adds).toHaveCount(3);
    for (const button of await adds.all()) await expect(button).toBeEnabled();
    const addedResponse = page.waitForResponse(response => response.request().method() === "POST" && /\/api\/v1\/admin\/products\/[^/]+\/photos$/.test(new URL(response.url()).pathname), { timeout: 45_000 });
    const chooser = page.waitForEvent("filechooser");
    await adds.first().click();
    await (await chooser).setFiles(join(__dirname, "../public/media/plants/agave-640.webp"));
    const added = await addedResponse;
    expect(added.ok(), added.ok() ? "First photo upload" : `First photo upload ${added.status()}: ${await added.text()}`).toBe(true);
    const addedBody = added.request().postDataJSON();
    expect(addedBody.imageDataUrl).toBeUndefined();
    expect(addedBody.stagedImages.map((image: { purpose: string }) => image.purpose).sort()).toEqual(["catalog", "detail"]);
    await expect(card.getByRole("button", { name: "Photo 1 of 1 (Main)" })).toBeVisible({ timeout: 30_000 });
    await expect(adds).toHaveCount(2);
    await expect(card.locator(".admin-photos__error")).toHaveCount(0);
    const after = await (await request.get(`/api/v1/products/${slug}`)).json();
    expect(after.id).toBe(before.id);
    expect(after.media).toHaveLength(2);
    expect(after.image.url).toContain("/storage/v1/object/public/");
    await page.goto(`/plants/${slug}`);
    await expect(page.locator(".product-detail__media img").first()).toHaveAttribute("src", /\/storage\/v1\/object\/public\//);
  });

  test("21. admin products and orders come in pages", async ({ page }) => {
    await page.goto("/admin/products");
    const pager = page.locator(".admin-pager");
    await expect(pager.locator(".admin-pager__count")).toHaveText(/^1–25 of \d+$/);
    const firstPage = await page.locator(".admin-product-card__name").allTextContents();
    await pager.getByRole("button", { name: "Page 2" }).click();
    await expect(pager.locator(".admin-pager__count")).toHaveText(/^26–50 of \d+$/);
    await expect.poll(async () => (await page.locator(".admin-product-card__name").allTextContents())[0]).not.toBe(firstPage[0]);

    const replacementRequests: string[] = [];
    page.on("request", request => {
      const url = new URL(request.url());
      if (url.pathname === "/api/v1/admin/products" && !url.searchParams.has("page")) replacementRequests.push(url.pathname);
    });
    await page.goto("/admin/orders");
    await expect(page.locator(".admin-pager__count")).toHaveText(/^1–25 of (2[6-9]|[3-9]\d)$/);
    await page.locator(".admin-pager").getByRole("button", { name: "Next" }).click();
    await expect(page.locator(".admin-pager__count")).toHaveText(/^26–\d+ of \d+$/);
    expect(replacementRequests).toEqual([]);
  });

  test("22. invoice: the reference layout in English and Arabic, no overlaps, one printed A4 page", async ({ page }) => {
    const order = (await (await page.request.get("/api/v1/admin/orders?page=1&tab=PENDING")).json()).items[0] as { id: string; orderNumber: string; invoiceToken: string; customerName: string };
    for (const language of ["en", "ar"] as const) {
      await page.addInitScript((value) => { try { localStorage.setItem("qleaves-language", value); } catch { /* private mode */ } }, language);
      await page.goto(`/invoice/${order.orderNumber}?token=${order.invoiceToken}`);
      const invoice = page.getByTestId("invoice");
      await expect(invoice).toHaveAttribute("dir", language === "ar" ? "rtl" : "ltr");
      // Band (logo, pattern), sheet (customer and facts, items, dark total bar with payment, footer), pattern base.
      for (const part of [".invoice__band .invoice__logo", ".invoice__motif", ".invoice__customer", ".invoice__facts", ".invoice__lines tbody tr", ".invoice__grand", ".invoice__payment", ".invoice__foot", ".invoice__base"]) {
        await expect(invoice.locator(part).first()).toBeVisible();
      }
      await expect(invoice).toContainText(order.customerName);
      await expect(invoice.locator(".invoice__grand dd")).toHaveText(/^\d+ QAR$/);
      await expect(invoice.locator(".invoice__customer")).toContainText(order.customerName);
      expect(await audit(page)).toEqual({ overlaps: [], overflow: 0 });
    }
    await page.emulateMedia({ media: "print" });
    const pdf = await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true });
    expect(pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g)).toHaveLength(1);
    await page.emulateMedia({ media: "screen" });
    // The admin copy is the same sheet beside the admin menu.
    await page.goto(`/admin/invoices/${order.id}`);
    await expect(page.getByTestId("invoice").locator(".invoice__grand")).toBeVisible();
    expect(await audit(page)).toEqual({ overlaps: [], overflow: 0 });
  });
});
