import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminOrdersPage } from "./AdminOrdersPage";
import { adminApi, type AdminOrder } from "./admin-api";
import { installPagedFakes } from "./test-pages";

vi.mock("./admin-api", () => ({
  adminApi: { orders: vi.fn(), products: vi.fn(), updateOrderStatus: vi.fn(), updatePaymentStatus: vi.fn(), acceptEditedOrder: vi.fn(), editDeclinedOrder: vi.fn(), deleteOrder: vi.fn(), restoreOrder: vi.fn(), setOrderArchived: vi.fn(), deleteOrders: vi.fn(), productsPage: vi.fn(), ordersPage: vi.fn(), invoicesPage: vi.fn(), order: vi.fn(), orderClearCount: vi.fn(), clearOrderTab: vi.fn() },
}));

function order(orderNumber: string, status: string): AdminOrder {
  return {
    id: orderNumber, orderNumber, customerName: `Customer ${orderNumber}`, phone: "+974 5555 1234",
    email: "c@example.com", addressLine1: "12 Palm Street", area: "Doha", paymentMethod: "COD",
    subtotalQar: 100, deliveryFeeQar: 0, deliveryChargePending: false, deliveryFeeConfirmedAt: "2026-10-27T09:00:00.000Z", status, paymentStatus: "PENDING", createdAt: "2026-10-27T09:00:00Z", editChanges: [], invoiceToken: "token",
    items: [{ id: `${orderNumber}-line`, productId: "plant-1", productName: "Monstera", sku: "MON", quantity: 1, unitPriceQar: 100 }],
  };
}

describe("AdminOrdersPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(adminApi.products).mockResolvedValue([]);
    installPagedFakes(adminApi);
    vi.mocked(adminApi.orders).mockResolvedValue([
      order("QL-1", "CONFIRMED"),
      order("QL-2", "CONFIRMED"),
      order("QL-3", "CONFIRMED"),
      order("QL-4", "PENDING"),
    ]);
  });
  afterEach(cleanup);

  it("groups confirmed orders under Confirmed with only the current order status choices", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter><AdminOrdersPage /></MemoryRouter></QueryClientProvider>);

    const acceptedTab = await screen.findByRole("tab", { name: "Confirmed (3)" });
    expect(screen.getByRole("tab", { name: "Pending (1)" })).toBeInTheDocument();
    await userEvent.click(acceptedTab);

    for (const id of ["QL-1", "QL-2", "QL-3"]) {
      const card = within(await screen.findByTestId(`order-${id}`));
      expect(card.getByRole("button", { name: "Back to Pending" })).toBeVisible();
      expect(card.getByRole("button", { name: "Mark delivered" })).toBeVisible();
      expect(card.queryByRole("combobox", { name: "Order status" })).not.toBeInTheDocument();
      expect(card.queryByRole("button", { name: /^(start preparing|out for delivery|complete)$/i })).not.toBeInTheDocument();
    }
    expect(screen.queryByTestId("order-QL-4")).not.toBeInTheDocument();
  });

  it("asks the server for one page of the chosen tab, searches it and clears a whole finished tab", async () => {
    vi.mocked(adminApi.orders).mockResolvedValue([order("QL-1", "PENDING"), order("QL-2", "PENDING"), order("QL-9", "DELIVERED")]);
    vi.mocked(adminApi.orderClearCount).mockResolvedValue({ count: 1 });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter><AdminOrdersPage /></MemoryRouter></QueryClientProvider>);

    expect(await screen.findByTestId("order-QL-2")).toBeInTheDocument();
    expect(adminApi.ordersPage).toHaveBeenLastCalledWith({ page: 1, pageSize: 25, tab: "PENDING", q: undefined, sort: "newest" });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "QL-1" } });
    await waitFor(() => expect(screen.queryByTestId("order-QL-2")).not.toBeInTheDocument(), { timeout: 3000 });
    expect(adminApi.ordersPage).toHaveBeenLastCalledWith(expect.objectContaining({ q: "QL-1", tab: "PENDING" }));
    expect(screen.getByText("1–1 of 1")).toBeInTheDocument();

    await userEvent.clear(screen.getByRole("searchbox"));
    await userEvent.click(screen.getByRole("tab", { name: /Delivered/ }));
    expect(await screen.findByTestId("order-QL-9")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear Delivered" }));
    await waitFor(() => expect(adminApi.clearOrderTab).toHaveBeenCalledWith("DELIVERED", 1));
  });

  it("explains why clearing a finished tab may delete nothing", async () => {
    vi.mocked(adminApi.orders).mockResolvedValue([{ ...order("QL-9", "DELIVERED"), paymentStatus: "PAID" }]);
    vi.mocked(adminApi.orderClearCount).mockResolvedValue({ count: 0 });
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><AdminOrdersPage /></MemoryRouter></QueryClientProvider>);
    await userEvent.click(await screen.findByRole("tab", { name: /Delivered/ }));
    await userEvent.click(screen.getByRole("button", { name: "Clear Delivered" }));
    expect(await screen.findByText(/No orders are eligible for deletion/)).toBeVisible();
    expect(adminApi.clearOrderTab).not.toHaveBeenCalled();
  });

  it("links every non-declined order to its invoice", async () => {
    vi.mocked(adminApi.orders).mockResolvedValue([order("QL-1", "CONFIRMED"), order("QL-9", "CANCELLED")]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter><AdminOrdersPage /></MemoryRouter></QueryClientProvider>);

    await userEvent.click(await screen.findByRole("tab", { name: /Confirmed/ }));
    expect(within(screen.getByTestId("order-QL-1")).getByRole("link", { name: "Invoice" })).toHaveAttribute("href", "/admin/invoices/QL-1");
    await userEvent.click(screen.getByRole("tab", { name: /Declined/ }));
    expect(within(screen.getByTestId("order-QL-9")).queryByRole("link", { name: "Invoice" })).not.toBeInTheDocument();
  });
  it("marks an order paid or not paid with a single switch, like the product Published badge", async () => {
    vi.mocked(adminApi.orders).mockResolvedValue([order("QL-1", "CONFIRMED")]);
    vi.mocked(adminApi.updatePaymentStatus).mockResolvedValue({ ...order("QL-1", "CONFIRMED"), paymentStatus: "PAID" });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter><AdminOrdersPage /></MemoryRouter></QueryClientProvider>);

    await userEvent.click(await screen.findByRole("tab", { name: /Confirmed/ }));
    const card = within(screen.getByTestId("order-QL-1"));
    expect(card.queryByRole("combobox", { name: "Order status" })).not.toBeInTheDocument();
    expect(card.getByRole("button", { name: "Back to Pending" })).toBeVisible();
    const toggle = card.getByRole("button", { name: "Payment status for QL-1: Not paid" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(toggle);

    expect(vi.mocked(adminApi.updatePaymentStatus).mock.calls[0]).toEqual(["QL-1", "PAID"]);
  });

  it.each(["COD", "FAWRAN"] as const)("uses the same payment toggle and charge guard for %s", async (paymentMethod) => {
    vi.mocked(adminApi.orders).mockResolvedValue([{ ...order("QL-1", "PENDING"), paymentMethod, deliveryChargePending: true }]);
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><AdminOrdersPage /></MemoryRouter></QueryClientProvider>);
    const card = within(await screen.findByTestId("order-QL-1"));
    expect(card.getByRole("button", { name: /Payment status.*Not paid/ })).toBeDisabled();
    expect(card.queryByRole("button", { name: "Confirm payment received" })).not.toBeInTheDocument();
  });

  it("offers a paid declined order restore while disabling deletion", async () => {
    const declined = { ...order("QL-1", "CANCELLED"), paymentStatus: "PAID", paymentVerifiedAt: "2026-12-11T00:00:00Z", refundRequiredAt: "2026-12-11T00:01:00Z" };
    vi.mocked(adminApi.orders).mockResolvedValue([declined]);
    vi.mocked(adminApi.restoreOrder).mockResolvedValue({ ...declined, status: "PENDING", refundRequiredAt: null });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    try {
      render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><AdminOrdersPage /></MemoryRouter></QueryClientProvider>);
      await userEvent.click(await screen.findByRole("tab", { name: /Declined/ }));
      const card = within(await screen.findByTestId("order-QL-1"));
      expect(card.getByRole("button", { name: "Delete" })).toBeDisabled();
      expect(card.getByRole("button", { name: /Payment status.*Paid/ })).toBeDisabled();
      const restore = card.getByRole("button", { name: "Restore to Pending" });
      await userEvent.click(restore);
      expect(adminApi.restoreOrder).not.toHaveBeenCalled();
      confirm.mockReturnValue(true);
      await userEvent.click(restore);
      expect(adminApi.restoreOrder).toHaveBeenCalledWith("QL-1", true);
    } finally { confirm.mockRestore(); }
  });

  it("opens and edits an eligible declined order without restoring it", async () => {
    const declined = order("QL-1", "CANCELLED");
    vi.mocked(adminApi.orders).mockResolvedValue([declined]);
    vi.mocked(adminApi.editDeclinedOrder).mockResolvedValue({ ...declined, subtotalQar: 200, items: [{ ...declined.items[0], quantity: 2 }] });
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><AdminOrdersPage /></MemoryRouter></QueryClientProvider>);
    await userEvent.click(await screen.findByRole("tab", { name: /Declined/ }));
    const card = within(await screen.findByTestId("order-QL-1"));
    await userEvent.click(card.getByRole("button", { name: "Order options" }));
    await userEvent.click(card.getByRole("button", { name: "Increase Monstera quantity" }));
    await userEvent.click(card.getByRole("button", { name: "Save declined order edits" }));
    await waitFor(() => expect(adminApi.editDeclinedOrder).toHaveBeenCalledWith("QL-1", [
      expect.objectContaining({ orderItemId: "QL-1-line", included: true, productId: "plant-1", quantity: 2 }),
    ]));
    expect(adminApi.restoreOrder).not.toHaveBeenCalled();
  });

  it("shows individual deletion on delivered orders but protects paid synced records", async () => {
    vi.mocked(adminApi.orders).mockResolvedValue([order("QL-1", "DELIVERED"), { ...order("QL-2", "DELIVERED"), paymentStatus: "PAID", sheetSyncedAt: "2026-12-11T00:00:00Z" }]);
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><AdminOrdersPage /></MemoryRouter></QueryClientProvider>);
    await userEvent.click(await screen.findByRole("tab", { name: /Delivered/ }));
    expect(within(await screen.findByTestId("order-QL-1")).getByRole("button", { name: "Delete" })).toBeEnabled();
    expect(within(await screen.findByTestId("order-QL-2")).getByRole("button", { name: "Delete" })).toBeDisabled();
  });

  it("archives and restores a paid delivered order without exposing deletion", async () => {
    const delivered = { ...order("QL-1", "DELIVERED"), paymentStatus: "PAID", sheetSyncedAt: "2026-12-11T00:00:00Z" };
    let current: AdminOrder = delivered;
    vi.mocked(adminApi.orders).mockImplementation(async () => [current]);
    vi.mocked(adminApi.setOrderArchived).mockImplementation(async (_id, archived) => {
      current = { ...current, archivedAt: archived ? "2026-12-11T01:00:00Z" : null };
      return current;
    });
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><AdminOrdersPage /></MemoryRouter></QueryClientProvider>);
    await userEvent.click(await screen.findByRole("tab", { name: /Delivered/ }));
    await userEvent.click(within(await screen.findByTestId("order-QL-1")).getByRole("button", { name: /^Archive$/ }));
    await waitFor(() => expect(screen.queryByTestId("order-QL-1")).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole("button", { name: "View archive" }));
    const archived = within(await screen.findByTestId("order-QL-1"));
    expect(archived.getByRole("link", { name: "Invoice" })).toBeVisible();
    expect(archived.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clear Delivered" })).not.toBeInTheDocument();
    await userEvent.click(archived.getByRole("button", { name: "Unarchive" }));
    await waitFor(() => expect(screen.queryByTestId("order-QL-1")).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole("button", { name: "Show delivered" }));
    expect(within(await screen.findByTestId("order-QL-1")).getByRole("button", { name: /^Archive$/ })).toBeVisible();
    expect(vi.mocked(adminApi.setOrderArchived).mock.calls).toEqual([["QL-1", true], ["QL-1", false]]);
  });

  it("sends the customer a thank-you with their invoice link, and says what changed in an edited order", async () => {
    vi.mocked(adminApi.orders).mockResolvedValue([{ ...order("QL-1", "CONFIRMED"), invoiceToken: "abc123", editChanges: [{ type: "removed", name: "Monstera", quantity: 1 }] }]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter><AdminOrdersPage /></MemoryRouter></QueryClientProvider>);

    await userEvent.click(await screen.findByRole("tab", { name: /Confirmed/ }));
    const link = within(screen.getByTestId("order-QL-1")).getByRole("link", { name: "Notify on WhatsApp" });
    const href = link.getAttribute("href")!;
    expect(href.startsWith("https://wa.me/97455551234?text=")).toBe(true);
    const text = decodeURIComponent(href.split("?text=")[1]);
    expect(text).toContain("Thank you for choosing us");
    expect(text).toContain("• Removed: Monstera × 1");
    expect(text).toContain(`Your invoice: ${window.location.origin}/invoice/QL-1?token=abc123`);
  });

  it("tells a customer with a pending order what is being changed before it is accepted", async () => {
    vi.mocked(adminApi.orders).mockResolvedValue([order("QL-4", "PENDING")]);
    vi.mocked(adminApi.products).mockResolvedValue([{ id: "plant-1", name: "Monstera", priceQar: 100, published: true }] as never);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter><AdminOrdersPage /></MemoryRouter></QueryClientProvider>);

    const card = within(await screen.findByTestId("order-QL-4"));
    const href = () => decodeURIComponent(card.getByRole("link", { name: "Notify on WhatsApp" }).getAttribute("href")!.split("?text=")[1]);
    expect(href()).toContain("we have received your order QL-4");
    expect(adminApi.products).not.toHaveBeenCalled();

    await userEvent.click(card.getByRole("button", { name: "Order options" }));
    await waitFor(() => expect(adminApi.products).toHaveBeenCalled());
    await userEvent.click(card.getByRole("button", { name: "Include" }));

    expect(href()).toContain("• Removed: Monstera × 1");
    expect(href()).not.toContain("Your invoice");
  });

  it("renders phone without an empty mailto link or null text when email is null", async () => {
    vi.mocked(adminApi.orders).mockResolvedValue([{ ...order("QL-5", "PENDING"), email: null }]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter><AdminOrdersPage /></MemoryRouter></QueryClientProvider>);

    const card = within(await screen.findByTestId("order-QL-5"));
    expect(card.getByRole("link", { name: "+974 5555 1234" })).toHaveAttribute("href", "tel:+974 5555 1234");
    expect(card.queryByText(/null|undefined/i)).not.toBeInTheDocument();
    expect(document.querySelector('[data-testid="order-QL-5"] a[href^="mailto:"]')).toBeNull();
  });

  it("disables Mark delivered while outdoor plant surcharges are pending confirmation", async () => {
    vi.mocked(adminApi.orders).mockResolvedValue([
      { ...order("QL-6", "CONFIRMED"), priceConfirmationPending: true },
    ]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter><AdminOrdersPage /></MemoryRouter></QueryClientProvider>);

    await userEvent.click(await screen.findByRole("tab", { name: "Confirmed (1)" }));
    const card = within(await screen.findByTestId("order-QL-6"));
    expect(card.getByRole("button", { name: "Mark delivered" })).toBeDisabled();
    expect(card.getByText("Confirm all outdoor plant surcharges before marking this order delivered.")).toBeInTheDocument();
  });
});
