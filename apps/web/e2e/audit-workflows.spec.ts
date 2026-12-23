import { expect, test } from "@playwright/test";

test("New Arrivals shows two compact cards from the shipped fallback", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/**", (route) => route.fulfill({ status: 503, json: {} }));
  await page.route("**/catalogue/**", (route) => route.abort());
  await page.goto("/");
  const shelf = page.getByTestId("shelf-new");
  await expect(shelf).toBeVisible();
  await shelf.evaluate((element) => window.scrollTo(0, element.getBoundingClientRect().top + window.scrollY - 76));
  await expect.poll(() => shelf.locator("img").first().evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  expect(await shelf.locator(".product-grid").evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(" ").length)).toBe(2);
  await page.screenshot({ path: info.outputPath("new-arrivals-390.png"), scale: "css" });
});

test("checkout validates required fields and invalid phones and preserves the cart after errors", async ({ page }) => {
  test.setTimeout(60_000);
  const product = await (await page.request.get("/api/v1/products/e2e-plant-004")).json();
  await page.addInitScript((item) => localStorage.setItem("qleaves-cart", JSON.stringify({ state: { items: [item] }, version: 0 })),
    { id: product.id, slug: product.slug, name: product.name, priceQar: product.priceQar, image: product.image, quantity: 1 });
  await page.route("**/maps/**", (route) => route.abort());
  // A failed tile fetch alone need not report an unavailable map. Explicitly fail the address search too.
  await page.route("**/api/v1/geo/search", (route) => route.fulfill({ status: 503, json: {} }));
  await page.goto("/checkout");
  const submit = page.locator('.checkout-form button[type="submit"]');
  await submit.click();
  expect(await page.locator('input[name="name"]').evaluate((input: HTMLInputElement) => input.validity.valueMissing)).toBe(true);
  expect(await page.locator('input[name="email"]').evaluate((input: HTMLInputElement) => input.required || input.validity.valueMissing)).toBe(false);
  await page.locator('input[name="name"]').fill("Audit Customer");
  await page.locator('input[name="phone"]').fill("not-a-phone");
  const picker = page.getByTestId("location-picker");
  await picker.scrollIntoViewIfNeeded();
  await picker.getByRole("combobox").fill("Lusail");
  const fallback = page.locator('.checkout-form__fallback input[type="checkbox"]');
  await expect(fallback).toBeVisible({ timeout: 15_000 });
  await fallback.check();
  await page.locator('input[name="address"]').fill("Test building and street");
  await page.locator('select[name="area"]').selectOption({ label: "Doha" });
  await submit.click();
  expect(await page.locator('input[name="phone"]').evaluate((input: HTMLInputElement) => input.validity.valueMissing || input.validity.patternMismatch)).toBe(true);
  await expect(submit).toBeEnabled();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("qleaves-cart")!).state.items.length)).toBe(1);
  await page.locator('input[name="phone"]').fill("55556789");
  let submittedEmail: unknown = undefined;
  await page.route("**/api/v1/orders", (route) => {
    submittedEmail = route.request().postDataJSON()?.email;
    return route.fulfill({ status: 503, json: { error: { code: "DATABASE_UNAVAILABLE", message: "unavailable" } } });
  });
  await submit.click();
  await expect(page.getByTestId("order-submission")).toBeVisible();
  expect(submittedEmail).toBe("");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("qleaves-cart")!).state.items.length)).toBe(1);
  await expect(page.locator("body")).not.toContainText("DATABASE_UNAVAILABLE");
});

test("case, Arabic and mixed search agree; sorting and price filters constrain results", async ({ page }) => {
  test.setTimeout(60_000);
  for (const query of ["E2E Plant 004", "e2e plant 004", "نبتة اختبار 004", "E2E اختبار 004"]) {
    const answer = page.waitForResponse((response) => response.url().includes("/api/v1/products?") && response.ok());
    await page.goto(`/shop?q=${encodeURIComponent(query)}`);
    const data = await (await answer).json();
    expect(data.items.map((item: { slug: string }) => item.slug)).toContain("e2e-plant-004");
    await expect(page.getByTestId("view-e2e-plant-004")).toBeVisible();
  }
  await page.goto("/shop?q=E2E");
  await expect(page.getByTestId("sort-select")).toBeVisible();
  let answer = page.waitForResponse((response) => response.url().includes("sort=price-desc") && response.ok());
  await page.getByTestId("sort-select").selectOption("price-desc");
  const sorted = (await (await answer).json()).items.map((item: { priceQar: number }) => item.priceQar);
  expect(sorted).toEqual([...sorted].sort((a: number, b: number) => b - a));
  answer = page.waitForResponse((response) => response.url().includes("maxPrice=100") && response.ok());
  await page.getByTestId("price-filter").selectOption("50-100");
  const filtered = (await (await answer).json()).items as Array<{ priceQar: number }>;
  expect(filtered.length).toBeGreaterThan(0);
  expect(filtered.every((item) => item.priceQar >= 50 && item.priceQar <= 100)).toBe(true);
});

test("isolated admin login, four tabs and permanent declined clearing", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await page.request.get("/api/v1/admin/orders")).status()).toBe(401);
  await page.goto("/admin/login");
  // This is the disposable local test-fixture password, never a production credential.
  await page.locator('input[type="password"]').fill(process.env.E2E_ADMIN_PASSWORD ?? "taimuomar");
  await page.locator('form button[type="submit"]').click();
  await expect(page).toHaveURL(/\/admin$/);
  const product = await (await page.request.get("/api/v1/products/e2e-plant-004")).json();
  const created = await page.request.post("/api/v1/orders", {
    headers: { "Idempotency-Key": crypto.randomUUID() },
    data: { customerName: "Audit Fixture", phone: "+974 5555 6789", email: "audit@example.test",
      addressLine1: "Test building, test street", area: "Doha", paymentMethod: "COD", deliveryFeeQar: 0,
      items: [{ productId: product.id, quantity: 1 }] },
  });
  expect(created.status()).toBe(201);
  const order = await created.json();
  expect((await page.request.patch(`/api/v1/admin/orders/${order.id}/status`, { data: { status: "CANCELLED" } })).ok()).toBe(true);
  await page.goto("/admin/orders");
  await expect(page.getByRole("tab")).toHaveCount(4);
  for (const label of ["Pending", "Confirmed", "Declined", "Delivered"]) await expect(page.getByRole("tab", { name: new RegExp(`^${label} \\(`) })).toBeVisible();
  await expect(page.locator(".admin-order-card").first()).toBeVisible();
  await page.screenshot({ path: info.outputPath("admin-orders.png") });
  await page.locator("#admin-order-panel-tab-CANCELLED").click();
  await expect(page.locator(".admin-delete-all")).toBeEnabled();
  const before = await (await page.request.get("/api/v1/admin/orders?page=1&tab=CANCELLED")).json();
  expect(before.items.length).toBeGreaterThan(0);
  page.once("dialog", (dialog) => dialog.accept());
  const cleared = page.waitForResponse((response) => response.url().endsWith("/admin/orders/clear-tab") && response.ok());
  await page.locator(".admin-delete-all").click();
  expect((await (await cleared).json()).deleted).toBeGreaterThan(0);
  // A deleted record returns 404, proving the action did not merely hide/archive it.
  expect((await page.request.get(`/api/v1/admin/orders/${order.id}`)).status()).toBe(404);
});
