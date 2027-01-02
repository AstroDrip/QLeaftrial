import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { OrderConfirmationPage } from "./OrderConfirmationPage";
import { rememberOrderSummary, type OrderSummary } from "./order-summary";

const summary: OrderSummary = {
  orderNumber: "QL-20261027-ABC123",
  items: [
    { name: "Peace Lily", nameAr: null, quantity: 2, unitPriceQar: 145 },
    { name: "Golden Pothos", nameAr: null, quantity: 1, unitPriceQar: 80 },
  ],
  subtotalQar: 370,
};

function renderAt(path: string, state?: unknown) {
  render(
    <MemoryRouter initialEntries={[{ pathname: path, state }]}>
      <Routes><Route path="/order/:orderNumber" element={<OrderConfirmationPage />} /></Routes>
    </MemoryRouter>,
  );
}

describe("OrderConfirmationPage", () => {
  afterEach(() => {
    cleanup();
    sessionStorage.clear();
  });

  it("shows the order that was actually placed", () => {
    renderAt(`/order/${summary.orderNumber}`, { order: summary });

    expect(screen.getByText(summary.orderNumber)).toBeInTheDocument();
    expect(screen.getByText("Peace Lily × 2")).toBeInTheDocument();
    expect(screen.getByText("290 QAR")).toBeInTheDocument();
    expect(screen.getByText("Golden Pothos")).toBeInTheDocument();
    // A product subtotal is not a finalized order total.
    expect(screen.getAllByText("370 QAR")).toHaveLength(1);
    expect(screen.getByTestId("delivery-line")).toHaveTextContent("Delivery available; final fee to be confirmed");
    expect(screen.queryByTestId("delivery-charge-notice")).not.toBeInTheDocument();
    expect(screen.queryByText(/Monstera/)).not.toBeInTheDocument();
  });

  it("shows delivery availability without a final total", () => {
    const small = { ...summary, orderNumber: "QL-20261113-SMALL1", items: [{ name: "Golden Pothos", nameAr: null, quantity: 1, unitPriceQar: 80 }], subtotalQar: 80, deliveryChargePending: true };
    renderAt(`/order/${small.orderNumber}`, { order: small });
    expect(screen.getByTestId("delivery-line")).toHaveTextContent("Delivery available");
    expect(screen.getByText("Product subtotal")).toBeInTheDocument();
    expect(screen.queryByTestId("delivery-charge-notice")).not.toBeInTheDocument();
  });

  it("recovers the summary after a refresh", () => {
    rememberOrderSummary(summary);
    renderAt(`/order/${summary.orderNumber}`);

    expect(screen.getByText("Peace Lily × 2")).toBeInTheDocument();
  });

  it("does not confirm an order it cannot verify", () => {
    rememberOrderSummary(summary);
    renderAt("/order/QL-OTHER");

    expect(screen.getByText("QL-OTHER")).toBeInTheDocument();
    expect(screen.queryByText(/QAR/)).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Order confirmation unavailable" })).toBeInTheDocument();
    expect(screen.queryByText(/We have received your order/)).not.toBeInTheDocument();
  });
});
