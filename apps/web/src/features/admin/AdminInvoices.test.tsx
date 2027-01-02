import { cleanup, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminInvoicePage } from "./AdminInvoicePage";
import { AdminInvoicesPage } from "./AdminInvoicesPage";
import { adminApi, type AdminOrder } from "./admin-api";
import { installPagedFakes } from "./test-pages";

vi.mock("./admin-api", () => ({ adminApi: { orders: vi.fn(), products: vi.fn(), productsPage: vi.fn(), ordersPage: vi.fn(), invoicesPage: vi.fn(), order: vi.fn(), clearOrderTab: vi.fn(), sheetsStatus: vi.fn(), syncSheets: vi.fn(), } }));

function order(id: string, overrides: Partial<AdminOrder> = {}): AdminOrder {
  return {
    id, orderNumber: `QL-${id}`, customerName: `Customer ${id}`, phone: "+974 5555 1234", email: "c@example.com", addressLine1: "Villa 1, Street 30", area: "Doha",
    paymentMethod: "COD", subtotalQar: 200, deliveryFeeQar: 0, deliveryChargePending: false, deliveryFeeConfirmedAt: "2026-10-28T09:00:00.000Z", status: "DELIVERED", paymentStatus: "PAID", createdAt: "2026-10-28T09:00:00Z", deliveryNotes: null, editChanges: [], invoiceToken: "token",
    items: [{ id: `${id}-1`, productId: "p1", productName: "Areca Palm", sku: "SP-1", quantity: 2, unitPriceQar: 100 }], ...overrides,
  };
}

function client() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(["storefront-settings"], { orderingEnabled: true, commercialRegistration: "CR-123", ecommerceLicense: null, businessAddress: "Doha, Qatar", supportEmail: null, supportPhone: null, deliveryFeeQar: 25 });
  return queryClient;
}

describe("admin invoices", () => {
  beforeEach(() => { installPagedFakes(adminApi); vi.mocked(adminApi.sheetsStatus).mockResolvedValue({ configured: false }); });
  beforeEach(() => vi.mocked(adminApi.orders).mockResolvedValue([
    order("a"), order("b", { paymentStatus: "PENDING", createdAt: "2026-10-27T10:00:00Z" }), order("c", { status: "CANCELLED" }),
  ]));
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it("lists invoices by day, skips declined orders and filters by payment", async () => {
    render(<QueryClientProvider client={client()}><MemoryRouter><AdminInvoicesPage /></MemoryRouter></QueryClientProvider>);

    expect(await screen.findByText("INV-QL-a")).toBeInTheDocument();
    expect(screen.getByText("INV-QL-b")).toBeInTheDocument();
    expect(screen.queryByText("INV-QL-c")).not.toBeInTheDocument();
    expect(screen.getAllByRole("region").length).toBe(3);

    fireEvent.click(screen.getByRole("button", { name: "Unpaid" }));
    await waitFor(() => expect(screen.queryByText("INV-QL-a")).not.toBeInTheDocument());
    expect(screen.getByText("INV-QL-b")).toBeInTheDocument();
    expect(adminApi.invoicesPage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, payment: "unpaid" }));

    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-10-28" } });
    expect(await screen.findByText("No invoices match these filters.")).toBeInTheDocument();
  });

  it("syncs all eligible invoices from the invoices tab", async () => {
    vi.mocked(adminApi.sheetsStatus).mockResolvedValue({ configured: true, tab: "Orders" });
    vi.mocked(adminApi.syncSheets).mockResolvedValue({ synced: 1 });
    render(<QueryClientProvider client={client()}><MemoryRouter><AdminInvoicesPage /></MemoryRouter></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Sync all orders now" }));
    expect(await screen.findByText('Updated 1 order in the "Orders" tab.')).toBeInTheDocument();
    expect(adminApi.syncSheets).toHaveBeenCalledOnce();
  });

  it("shows a printable invoice with business details, items and totals", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
    render(
      <QueryClientProvider client={client()}>
        <MemoryRouter initialEntries={["/admin/invoices/a"]}><Routes><Route path="/admin/invoices/:orderId" element={<AdminInvoicePage />} /></Routes></MemoryRouter>
      </QueryClientProvider>,
    );

    const invoice = await screen.findByTestId("invoice");
    expect(within(invoice).getByRole("img", { name: "QLeaves — Life in Every Leaf" }))
      .toHaveAttribute("src", "/brand/qleaves-logo-life-in-every-leaf.png");
    expect(within(invoice).getByText("INV-QL-a")).toBeInTheDocument();
    expect(within(invoice).getByText("Commercial Registration: CR-123")).toBeInTheDocument();
    expect(within(invoice).getByText("Customer a")).toBeInTheDocument();
    expect(within(invoice).getByText("Areca Palm")).toBeInTheDocument();
    // 2 x 100 QAR: the line amount (currency named once, in the column heading) and the total in the dark bar.
    // Without a delivery line there is no subtotal either: it would only repeat the total.
    expect(within(invoice).getByRole("columnheader", { name: "Amount (QAR)" })).toBeInTheDocument();
    expect(within(invoice).getByRole("cell", { name: "200" })).toBeInTheDocument();
    expect(invoice.querySelector(".invoice__item-meta")).toHaveTextContent("100 each");
    expect(invoice.querySelector(".invoice__grand dd")).toHaveTextContent("200 QAR");
    expect(invoice.querySelector(".invoice__payment")).toHaveTextContent(/^Cash on delivery$/);
    expect(within(invoice).queryByText(/Payment pending|Paid/)).not.toBeInTheDocument();
    expect(within(invoice).queryByText("Delivery")).not.toBeInTheDocument();
    expect(within(invoice).queryByText("Subtotal")).not.toBeInTheDocument();
    // The customer comes first, before the items.
    const customer = invoice.querySelector(".invoice__customer")!;
    expect(customer.compareDocumentPosition(invoice.querySelector(".invoice__lines")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Print / save as PDF" }));
    expect(print).toHaveBeenCalledOnce();
  });

  it("shows the invoice date and time in Qatar time whatever the browser time zone is", async () => {
    // 21:30 UTC on the 28th is 00:30 on the 29th in Qatar (UTC+3).
    vi.mocked(adminApi.orders).mockResolvedValue([order("a", { createdAt: "2026-10-28T21:30:00Z" })]);
    render(
      <QueryClientProvider client={client()}>
        <MemoryRouter initialEntries={["/admin/invoices/a"]}><Routes><Route path="/admin/invoices/:orderId" element={<AdminInvoicePage />} /></Routes></MemoryRouter>
      </QueryClientProvider>,
    );

    const invoice = await screen.findByTestId("invoice");
    expect(within(invoice).getByText("Date")).toBeInTheDocument();
    expect(within(invoice).getByText("29 October 2026")).toBeInTheDocument();
    expect(within(invoice).getByText("Time (Qatar)")).toBeInTheDocument();
    expect(within(invoice).getByText(/^12:30\s?am$/i)).toBeInTheDocument();
  });

  it("refuses to show an invoice for a declined order or an unknown id", async () => {
    const view = (id: string) => render(
      <QueryClientProvider client={client()}>
        <MemoryRouter initialEntries={[`/admin/invoices/${id}`]}><Routes><Route path="/admin/invoices/:orderId" element={<AdminInvoicePage />} /></Routes></MemoryRouter>
      </QueryClientProvider>,
    );

    view("c");
    expect(await screen.findByText("Declined orders do not have an invoice.")).toBeInTheDocument();
    expect(screen.queryByTestId("invoice")).not.toBeInTheDocument();
    cleanup();
    view("zzz");
    expect(await screen.findByText("This invoice could not be found.")).toBeInTheDocument();
  });
});
