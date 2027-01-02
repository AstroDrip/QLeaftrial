import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OrderDeliveryAndSheet } from "./OrderDeliveryAndSheet";
import { adminApi, type AdminOrder, type OrderNotification } from "./admin-api";
import { ApiClientError } from "../../lib/api-error";

vi.mock("./admin-api", () => ({ adminApi: { retryNotification: vi.fn(), confirmDeliveryFee: vi.fn(), confirmPrices: vi.fn(), syncOrderToSheet: vi.fn(), reviewLink: vi.fn() } }));

const order = (status: OrderNotification["status"] | null) => ({
  id: "o1", orderNumber: "QL-1", status: "PENDING", deliveryFeeQar: 0, deliveryChargePending: false, deliveryFeeConfirmedAt: "2026-10-28T09:00:00.000Z",
  ...(status ? { notifications: [{ id: "n1", eventType: "ORDER_CREATED", status, attempts: 1 }] } : {}),
}) as AdminOrder;

function show(value: AdminOrder, isArabic = false) {
  return render(<QueryClientProvider client={new QueryClient()}><OrderDeliveryAndSheet order={value} isArabic={isArabic} /></QueryClientProvider>);
}

describe("order email status in admin", () => {
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it("says whether the shop's email for the order was sent, is waiting, or is not set up", () => {
    show(order("SENT"));
    expect(screen.getByTestId("order-email-status")).toHaveTextContent("Order email sent");
    cleanup();
    show(order("PENDING"));
    expect(screen.getByTestId("order-email-status")).toHaveTextContent("Order email waiting to be sent");
    cleanup();
    show(order("DISABLED"), true);
    expect(screen.getByTestId("order-email-status")).toHaveTextContent("بريد الطلبات غير مُعدّ");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    cleanup();
    // Orders placed before emails existed show no email status.
    show(order(null));
    expect(screen.queryByTestId("order-email-status")).not.toBeInTheDocument();
  });

  it("offers to send a failed email again", async () => {
    vi.mocked(adminApi.retryNotification).mockResolvedValue({ id: "n1", eventType: "ORDER_CREATED", status: "SENT", attempts: 1 });
    show(order("FAILED"));
    expect(screen.getByTestId("order-email-status")).toHaveTextContent("Order email was not delivered");
    await userEvent.click(screen.getByRole("button", { name: "Send again" }));
    await waitFor(() => expect(adminApi.retryNotification).toHaveBeenCalledWith("n1"));
  });

  it("submits additive per-unit surcharge (including 0) and displays base + surcharge = final price", async () => {
    const outdoorOrder = {
      id: "o2",
      orderNumber: "QL-2",
      status: "CONFIRMED",
      deliveryFeeQar: 0,
      deliveryChargePending: false,
      deliveryFeeConfirmedAt: "2026-10-28T09:00:00.000Z",
      priceConfirmationPending: true,
      items: [
        { id: "oi-1", productId: "p1", productName: "Olive Tree", sku: "OLV", quantity: 2, unitPriceQar: 300, priceToConfirm: true, priceSurchargeQar: 0 },
      ],
    } as AdminOrder;
    vi.mocked(adminApi.confirmPrices).mockResolvedValue(outdoorOrder);

    show(outdoorOrder);
    const input = screen.getByLabelText("Additional surcharge per plant unit: Olive Tree (QAR)");
    expect(input).toHaveValue(0);
    expect(screen.getByText("Base: 300 QAR + Surcharge: 0 QAR = Final: 300 QAR per plant")).toBeInTheDocument();

    await userEvent.clear(input);
    await userEvent.type(input, "80");
    expect(screen.getByText("Base: 300 QAR + Surcharge: 80 QAR = Final: 380 QAR per plant")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Confirm prices" }));
    await waitFor(() => expect(adminApi.confirmPrices).toHaveBeenCalledWith("o2", [{ orderItemId: "oi-1", surchargeQar: 80 }]));
  });
});

describe("manual review links", () => {
  afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });
  const delivered = { id: "o2", orderNumber: "QL-22", status: "DELIVERED", deliveryFeeQar: 0, deliveryChargePending: false, deliveryFeeConfirmedAt: "2026-10-28T09:00:00.000Z", customerName: "Maya", phone: "+974 5555 1234" } as AdminOrder;
  it("only offers the control for delivered orders and then shows link expiry and normalized WhatsApp destination", async () => {
    show(order(null)); expect(screen.queryByTestId("review-link-control")).not.toBeInTheDocument();
    vi.mocked(adminApi.reviewLink).mockResolvedValue({ url: "https://qleaves.qa/review#token=abc", expiresAt: "2027-06-01T00:00:00.000Z" });
    show(delivered);
    await userEvent.click(screen.getByRole("button", { name: "Get review link" }));
    await waitFor(() => expect(adminApi.reviewLink).toHaveBeenCalledWith("o2"));
    expect(screen.getByText(/Valid until/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open WhatsApp message" })).toHaveAttribute("href", expect.stringContaining("https://wa.me/97455551234?text="));
  });
  it("shows retryable API errors and a clear already-reviewed state", async () => {
    vi.mocked(adminApi.reviewLink).mockRejectedValueOnce(new TypeError("fetch failed")).mockResolvedValueOnce({ url: "https://qleaves.qa/review#token=x", expiresAt: "2027-06-01T00:00:00Z" });
    show(delivered); await userEvent.click(screen.getByRole("button", { name: "Get review link" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't reach/i);
    await userEvent.click(screen.getByRole("button", { name: "Get review link" }));
    expect(await screen.findByRole("button", { name: "Copy link" })).toBeInTheDocument();
    cleanup();
    vi.mocked(adminApi.reviewLink).mockRejectedValueOnce(new ApiClientError("reviewed", "REVIEW_ALREADY_SUBMITTED", undefined, 409));
    show(delivered); await userEvent.click(screen.getByRole("button", { name: "Get review link" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A review has already been submitted for this order.");
  });
  it("exposes a selectable fallback when clipboard access is denied and keeps copy available for invalid phone", async () => {
    vi.mocked(adminApi.reviewLink).mockResolvedValue({ url: "https://qleaves.qa/review#token=x", expiresAt: "2027-06-01T00:00:00Z" });
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
    show({ ...delivered, phone: "invalid" } as AdminOrder);
    await userEvent.click(screen.getByRole("button", { name: "Get review link" }));
    await userEvent.click(await screen.findByRole("button", { name: "Copy link" }));
    expect(await screen.findByLabelText("Review link")).toHaveValue("https://qleaves.qa/review#token=x");
    expect(screen.queryByRole("link", { name: "Open WhatsApp message" })).not.toBeInTheDocument();
  });
  it("reports successful copying", async () => {
    vi.mocked(adminApi.reviewLink).mockResolvedValue({ url: "https://qleaves.qa/review#token=x", expiresAt: "2027-06-01T00:00:00Z" });
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    show(delivered); await userEvent.click(screen.getByRole("button", { name: "Get review link" }));
    await userEvent.click(await screen.findByRole("button", { name: "Copy link" }));
    expect(await screen.findByRole("button", { name: "Link copied" })).toBeInTheDocument();
  });
});
