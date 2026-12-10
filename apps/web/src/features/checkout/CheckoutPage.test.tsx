import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useEffect } from "react";
import { CheckoutPage } from "./CheckoutPage";

// jsdom has no WebGL: the map is replaced by a stand-in that can drop the pin (Souq Waqif) or report a failed map.
const mapControl = vi.hoisted(() => ({ fails: false }));
vi.mock("../map/QatarMap", () => {
  function StubMap(props: { onPinMove?: (point: { latitude: number; longitude: number }) => void; onReady?: () => void; onError?: () => void }) {
    useEffect(() => { if (mapControl.fails) props.onError?.(); else props.onReady?.(); }, []);
    return <button type="button" onClick={() => props.onPinMove?.({ latitude: 25.2867, longitude: 51.5333 })}>Test: drop pin</button>;
  }
  return { default: StubMap, QatarMap: StubMap };
});
import { useCartStore } from "../cart/cart-store";
import { resetOrderSubmissionForTests } from "./order-submission";

const plant = (priceQar: number, quantity = 1) => ({ id: "plant-1", slug: "plant", name: "Plant", priceQar, stock: 20, image: null, quantity });

// Geo requests get a fixed Qatar answer; everything else goes to the test's own fetch mock.
const reverseAnswer: Record<string, unknown> = { inQatar: true, formattedAddress: "Ali Bin Abdulla Street, Souq Waqif, Qatar", area: "Souq Waqif", street: "Ali Bin Abdulla Street", landmark: null, precision: "street" };
function renderCheckout(fetchMock = vi.fn(), settings = {}) {
  vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes("/api/v1/geo/")) return Promise.resolve({ ok: true, status: 200, json: async () => reverseAnswer } as Response);
    if (String(input) === "/api/v1/storefront/settings") return Promise.resolve({ ok: true, json: async () => settings } as Response);
    return fetchMock(input, init);
  }));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/checkout"]}>
        <Routes>
          <Route path="/checkout" element={<CheckoutPage />} />
          <Route path="/order/:orderNumber" element={<p>Order placed</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("CheckoutPage", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    useCartStore.setState({ items: [] });
    // The runner keeps an unconfirmed order on purpose; each test starts as a fresh tab on a fresh device.
    resetOrderSubmissionForTests();
    localStorage.clear();
  });

  it("below 150 QAR, says delivery is available and invents no price", async () => {
    useCartStore.setState({ items: [plant(20)] });
    renderCheckout();

    expect(await screen.findByRole("option", { name: "Al Khor" })).toBeInTheDocument();
    expect(screen.getByTestId("delivery-line")).toHaveTextContent("Delivery available");
    const summary = screen.getByRole("heading", { name: "Order summary" }).parentElement!;
    expect(summary).toHaveTextContent("Delivery available");
    expect(summary).toHaveTextContent("Product subtotal20 QAR");
    expect(summary).not.toHaveTextContent(/Free|to be confirmed|contact you/i);
    expect(screen.queryByTestId("delivery-charge-notice")).not.toBeInTheDocument();
  });

  it("offers configured Fawran but tells small orders to wait before transferring", async () => {
    useCartStore.setState({ items: [plant(100)] });
    renderCheckout(vi.fn(), { fawran: { name: "Fixture merchant", identifier: "fixture-only" } });
    await userEvent.click(await screen.findByRole("radio", { name: "Account Transfer" }));
    expect(screen.getByText(/wait for the shop to confirm the final amount/i)).toBeVisible();
    expect(screen.queryByText(/fixture-only/)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/transfer reference/i)).toBeInTheDocument();
  });

  it("clears an unsent Fawran reference when switching back to COD", async () => {
    useCartStore.setState({ items: [plant(100)] });
    renderCheckout(vi.fn(), { fawran: { name: "Fixture merchant", identifier: "fixture-only" } });
    await userEvent.click(await screen.findByRole("radio", { name: "Account Transfer" }));
    await userEvent.type(screen.getByLabelText(/transfer reference/i), "fixture-reference");
    await userEvent.click(screen.getByRole("radio", { name: /cash on delivery/i }));
    expect(screen.queryByLabelText(/transfer reference/i)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "Account Transfer" }));
    expect(screen.getByLabelText(/transfer reference/i)).toHaveValue("");
  });

  it("keeps delivery owner-confirmed at both 149 and 150 QAR", async () => {
    useCartStore.setState({ items: [plant(149)] });
    renderCheckout();
    expect(await screen.findByTestId("delivery-line")).toBeInTheDocument();
    cleanup();

    useCartStore.setState({ items: [plant(75, 2)] });
    renderCheckout();
    await screen.findByRole("option", { name: "Al Khor" });
    expect(screen.getByTestId("delivery-line")).toBeInTheDocument();
    const summary = screen.getByRole("heading", { name: "Order summary" }).parentElement!;
    expect(summary).toHaveTextContent("Delivery available");
    expect(summary).toHaveTextContent("Product subtotal150 QAR");
  });

  it("allows a small order without encouraging a delivery reward", async () => {
    useCartStore.setState({ items: [plant(20)] });
    renderCheckout();

    expect(await screen.findByTestId("delivery-line")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Place order" })).toBeEnabled();
  });

  it("does not offer free delivery on larger orders", async () => {
    useCartStore.setState({ items: [plant(75, 2)] });
    renderCheckout();

    expect(await screen.findByTestId("delivery-line")).toBeInTheDocument();
    expect(screen.queryByText(/unlocked free delivery/i)).not.toBeInTheDocument();
  });

  it("places a small order without sending any delivery charge", async () => {
    useCartStore.setState({ items: [plant(20)] });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ orderNumber: "QL-20261028-AAA111", subtotalQar: 20, deliveryFeeQar: 0, items: [{ productId: "plant-1", productName: "Plant", quantity: 1, unitPriceQar: 20 }] }),
    });
    renderCheckout(fetchMock);

    fireEvent.change(screen.getByPlaceholderText("Aisha Rahman"), { target: { value: "Aisha Rahman" } });
    fireEvent.change(screen.getByPlaceholderText("+974 5555 1234"), { target: { value: "+974 5555 1234" } });
    fireEvent.change(screen.getByPlaceholderText("hello@example.com"), { target: { value: "aisha@example.com" } });
    fireEvent.change(screen.getByPlaceholderText("Villa 12, Street 30"), { target: { value: "Villa 12, Street 30" } });
    fireEvent.change(screen.getByRole("combobox", { name: /area or town/i }), { target: { value: "Al Khor" } });
    await confirmPin();
    await userEvent.click(screen.getByRole("button", { name: "Place order" }));

    await waitFor(() => expect(screen.getByText("Order placed")).toBeInTheDocument());
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as Record<string, unknown>;
    expect(body).not.toHaveProperty("deliveryFeeQar");
    expect(body.deliveryLocation).toMatchObject({ latitude: 25.2867, longitude: 51.5333, source: "pin", formattedAddress: "Ali Bin Abdulla Street, Souq Waqif, Qatar", street: "Ali Bin Abdulla Street" });
    expect(body.items).toEqual([{ productId: "plant-1", quantity: 1 }]);
  }, 30_000);

  async function confirmPin() {
    await userEvent.click(await screen.findByRole("button", { name: "Test: drop pin" }));
    await userEvent.click(await screen.findByRole("button", { name: "Confirm delivery location" }));
    expect(await screen.findByText("Delivery location confirmed")).toBeInTheDocument();
  }

  async function fillForm() {
    await userEvent.type(screen.getByPlaceholderText("Aisha Rahman"), "Aisha Rahman");
    await userEvent.type(screen.getByPlaceholderText("+974 5555 1234"), "+974 5555 1234");
    await userEvent.type(screen.getByPlaceholderText("hello@example.com"), "aisha@example.com");
    await userEvent.type(screen.getByPlaceholderText("Villa 12, Street 30"), "Villa 12, Street 30");
    fireEvent.change(screen.getByRole("combobox", { name: /area or town/i }), { target: { value: "Al Khor" } });
    await confirmPin();
  }

  it("sends one request for a double tap, then recovers a dropped answer with the same key, without asking the customer", async () => {
    useCartStore.setState({ items: [plant(20)] });
    let release: (value: unknown) => void = () => undefined;
    const fetchMock = vi.fn()
      .mockImplementationOnce(() => new Promise((_, reject) => { release = () => reject(new TypeError("Failed to fetch")); }))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ orderNumber: "QL-20261112-RETRY1", subtotalQar: 20, items: [{ productId: "plant-1", productName: "Plant", quantity: 1, unitPriceQar: 20 }] }),
      });
    renderCheckout(fetchMock);
    await fillForm();

    const button = screen.getByRole("button", { name: "Place order" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByRole("button", { name: /placing your order/i })).toBeDisabled();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // The connection drops: no error, no second order button; a calm "confirming" state while it retries by itself.
    release(undefined);
    expect(await screen.findByTestId("order-submission")).toHaveTextContent(/confirming your order/i);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Place order" })).not.toBeInTheDocument();
    expect(useCartStore.getState().items).toHaveLength(1);

    await waitFor(() => expect(screen.getByText("Order placed")).toBeInTheDocument(), { timeout: 4_000 });
    const keys = fetchMock.mock.calls.map((call) => (call[1].headers as Record<string, string>)["Idempotency-Key"]);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toMatch(/^checkout-[\w-]{16,}$/);
    expect(keys[1]).toBe(keys[0]);
    expect(fetchMock.mock.calls[1][1].body).toBe(fetchMock.mock.calls[0][1].body);
    expect(useCartStore.getState().items).toHaveLength(0);
  });

  it("keeps a briefly unavailable shop calm: no error code, no reference, no second order, cart kept", async () => {
    useCartStore.setState({ items: [plant(20)] });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      headers: new Headers(),
      json: async () => ({ error: { code: "DATABASE_UNAVAILABLE", message: "Database connection failed", requestId: "req_9" } }),
    });
    renderCheckout(fetchMock);
    await fillForm();
    await userEvent.click(screen.getByRole("button", { name: "Place order" }));

    const panel = await screen.findByTestId("order-submission");
    expect(panel).toHaveTextContent(/confirming your order/i);
    expect(document.body).not.toHaveTextContent(/req_9|DATABASE_UNAVAILABLE|Database connection failed|503/);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(useCartStore.getState().items).toHaveLength(1);
  });

  it("asks for a confirmed delivery location before sending the order", async () => {
    useCartStore.setState({ items: [plant(20)] });
    const fetchMock = vi.fn();
    renderCheckout(fetchMock);
    await userEvent.type(screen.getByPlaceholderText("Aisha Rahman"), "Aisha Rahman");
    await userEvent.type(screen.getByPlaceholderText("+974 5555 1234"), "+974 5555 1234");
    await userEvent.type(screen.getByPlaceholderText("hello@example.com"), "aisha@example.com");
    await userEvent.type(screen.getByPlaceholderText("Villa 12, Street 30"), "Villa 12, Street 30");
    fireEvent.change(screen.getByRole("combobox", { name: /area or town/i }), { target: { value: "Al Khor" } });
    await userEvent.click(screen.getByRole("button", { name: "Place order" }));
    expect(await screen.findByText("Please find your delivery location on the map and confirm it.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    // A pin that is placed but not confirmed is not enough either.
    await userEvent.click(await screen.findByRole("button", { name: "Test: drop pin" }));
    await userEvent.click(screen.getByRole("button", { name: "Place order" }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("offers a written-address order only when the map cannot be used, and marks it for the team", async () => {
    mapControl.fails = true;
    try {
      useCartStore.setState({ items: [plant(20)] });
      const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ orderNumber: "QL-20261113-MANUAL", subtotalQar: 20, items: [{ productId: "plant-1", productName: "Plant", quantity: 1, unitPriceQar: 20 }] }) });
      renderCheckout(fetchMock);
      await userEvent.type(screen.getByPlaceholderText("Aisha Rahman"), "Aisha Rahman");
      await userEvent.type(screen.getByPlaceholderText("+974 5555 1234"), "+974 5555 1234");
      await userEvent.type(screen.getByPlaceholderText("hello@example.com"), "aisha@example.com");
      await userEvent.type(screen.getByPlaceholderText("Villa 12, Street 30"), "Villa 12, Street 30");
      fireEvent.change(screen.getByRole("combobox", { name: /area or town/i }), { target: { value: "Al Khor" } });
      await userEvent.click(await screen.findByRole("checkbox", { name: /continue with my written address/i }));
      await userEvent.click(screen.getByRole("button", { name: "Place order" }));
      await waitFor(() => expect(screen.getByText("Order placed")).toBeInTheDocument());
      const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as Record<string, unknown>;
      expect(body.deliveryLocationManual).toBe(true);
      expect(body).not.toHaveProperty("deliveryLocation");
    } finally {
      mapControl.fails = false;
    }
  });

  it("sends the customer back to the map when the server finds the confirmation stale", async () => {
    useCartStore.setState({ items: [plant(20)] });
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 400, json: async () => ({ error: { code: "LOCATION_CONFIRMATION_STALE", message: "x" } }) });
    renderCheckout(fetchMock);
    await fillForm();
    await userEvent.click(screen.getByRole("button", { name: "Place order" }));
    expect(await screen.findByText("Please confirm your delivery location again.")).toBeInTheDocument();
    expect(screen.queryByText("Delivery location confirmed")).not.toBeInTheDocument();
  });

  it("fills the address line and delivery area from the pin, and stops once the customer edits them", async () => {
    reverseAnswer.municipality = { key: "doha", en: "Doha", ar: "الدوحة", label: "Doha", labelAr: "الدوحة" };
    try {
      useCartStore.setState({ items: [plant(20)] });
      renderCheckout(vi.fn());
      await userEvent.click(await screen.findByRole("button", { name: "Test: drop pin" }));
      const address = screen.getByPlaceholderText("Villa 12, Street 30");
      await waitFor(() => expect(address).toHaveValue("Ali Bin Abdulla Street, Souq Waqif"));
      expect(screen.getByRole("combobox", { name: /area or town/i })).toHaveValue("Doha");

      await userEvent.type(screen.getByLabelText(/^Building/), "7");
      await userEvent.type(screen.getByLabelText(/^Zone/), "3");
      await waitFor(() => expect(address).toHaveValue("Building 7, Ali Bin Abdulla Street, Zone 3, Souq Waqif"));

      await userEvent.clear(address);
      await userEvent.type(address, "Villa 9, my own words");
      await userEvent.type(screen.getByLabelText("Floor / flat"), "Flat 2");
      expect(address).toHaveValue("Villa 9, my own words");
    } finally {
      delete reverseAnswer.municipality;
    }
  });

  it("offers every municipality in Qatar and selects the pin's one, wherever it is", async () => {
    reverseAnswer.municipality = { key: "alDaayen", en: "Al Daayen", ar: "الضعاين", label: "Al Daayen", labelAr: "الضعاين" };
    try {
      useCartStore.setState({ items: [plant(20)] });
      renderCheckout(vi.fn());
      const area = screen.getByRole("combobox", { name: /area or town/i });
      const options = [...area.querySelectorAll("option")].map((option) => option.textContent);
      expect(options).toEqual(["Select a delivery area", "Doha", "Al Rayyan", "Al Wakrah", "Al Khor", "Umm Salal", "Al Daayen", "Al Shamal", "Al Shahaniya"]);
      await userEvent.click(await screen.findByRole("button", { name: "Test: drop pin" }));
      await waitFor(() => expect(area).toHaveValue("Al Daayen"));
    } finally {
      delete reverseAnswer.municipality;
    }
  });

  it("sends the total the customer saw, and on a price change updates the cart and says what changed", async () => {
    useCartStore.setState({ items: [plant(100, 2)] });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      headers: new Headers(),
      json: async () => ({ error: { code: "PRICE_CHANGED", message: "Prices have changed", details: { subtotalQar: 240, items: [{ productId: "plant-1", name: "Plant", priceQar: 120 }] } } }),
    });
    renderCheckout(fetchMock);
    await fillForm();
    await userEvent.click(screen.getByRole("button", { name: "Place order" }));

    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string).expectedSubtotalQar).toBe(200);
    expect(await screen.findByRole("alert")).toHaveTextContent("Plant is now QAR 120 (was QAR 100)");
    expect(useCartStore.getState().items[0]).toMatchObject({ priceQar: 120, quantity: 2 });
    // Nothing was ordered: the customer places it again at the new price, when they are ready.
    expect(screen.getByRole("button", { name: "Place order" })).toBeEnabled();
    expect(screen.queryByText("Order placed")).not.toBeInTheDocument();
  });
});
