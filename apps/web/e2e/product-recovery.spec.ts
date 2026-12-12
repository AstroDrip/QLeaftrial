import { expect, test } from "@playwright/test";

const slug = "recovery-fixture";
const plant = {
  id: slug, slug, name: "Saved pothos", description: "Saved description", category: "Indoor",
  nameAr: "بوتس", descriptionAr: null, categoryAr: null, light: null, lightAr: null,
  watering: "Allow the soil to dry", priceQar: 75, image: null, media: [],
};
const snapshot = { version: "test", generatedAt: "2026-01-01T00:00:00Z", productCount: 1, products: [plant] };

test("uses the static catalogue on a cold direct visit and recovers in place", async ({ page }, info) => {
  await page.route("**/catalogue/catalogue.json", (route) => route.fulfill({ json: snapshot }));
  await page.route("**/api/v1/catalogue", (route) => route.abort());
  test.setTimeout(45_000);
  let available = false;
  let attempts = 0;
  await page.route(`**/api/v1/products/${slug}?*`, (route) => {
    attempts++;
    return available ? route.fulfill({ json: { ...plant, name: "Live pothos", priceQar: 80 } }) : route.fulfill({ status: 503 });
  });
  await page.goto(`/plants/${slug}`);
  await expect(page.getByRole("heading", { name: "Saved pothos" })).toBeVisible();
  await expect(page.getByText("Saved description")).toBeVisible();
  await expect(page.getByTestId("product-saved")).toBeVisible();
  await page.screenshot({ path: info.outputPath("saved-product.png"), fullPage: true });
  await expect(page.getByTestId("product-saved").getByRole("button")).toHaveCount(0);
  await expect.poll(() => attempts, { timeout: 10_000 }).toBeGreaterThanOrEqual(3);
  available = true;
  // Recovery is automatic; no click, refresh or navigation.
  await expect(page.getByRole("heading", { name: "Live pothos" })).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId("product-saved")).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/plants/${slug}$`));
});

test("an authoritative 404 removes the snapshot product", async ({ page }) => {
  await page.route("**/catalogue/catalogue.json", (route) => route.fulfill({ json: snapshot }));
  await page.route("**/api/v1/catalogue", (route) => route.abort());
  await page.route(`**/api/v1/products/${slug}?*`, (route) => route.fulfill({ status: 404 }));
  await page.goto(`/plants/${slug}`);
  await expect(page.getByTestId("product-not-found")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Saved pothos" })).toHaveCount(0);
});

for (const response of [500, 502, "invalid JSON"] as const) {
  test(`a direct product page can use the catalogue after ${response}`, async ({ page }) => {
    await page.route("**/catalogue/catalogue.json", (route) => route.fulfill({ json: snapshot }));
    await page.route("**/api/v1/catalogue", (route) => route.abort());
    await page.route(`**/api/v1/products/${slug}?*`, (route) => response === "invalid JSON"
      ? route.fulfill({ contentType: "application/json", body: "invalid" })
      : route.fulfill({ status: response }));
    await page.goto(`/plants/${slug}`);
    await expect(page.getByRole("heading", { name: "Saved pothos" })).toBeVisible();
    await expect(page.getByTestId("product-saved")).toBeVisible();
  });
}
