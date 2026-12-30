import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { FloatingWhatsApp } from "./FloatingWhatsApp";
import { setPlantEnquiry } from "../content/enquiry";

vi.mock("../app/providers", () => ({ useSiteLanguage: () => ({ isArabic: window.localStorage.getItem("test-language") === "ar" }) }));
const footer = { current: document.createElement("footer") };
function page(path: string) { return render(<MemoryRouter initialEntries={[path]}><FloatingWhatsApp footer={footer} /></MemoryRouter>); }

describe("FloatingWhatsApp", () => {
  afterEach(() => { cleanup(); window.localStorage.clear(); setPlantEnquiry("")(); });
  it("is visible on ordinary public pages and uses the general message", () => {
    page("/about");
    expect(screen.getByTestId("floating-whatsapp")).toHaveAttribute("href", expect.stringContaining("Hello%2C%20I'd%20like%20to%20enquire"));
  });
  it.each(["/cart", "/checkout", "/review", "/order/Q-123", "/invoice/Q-123"]) ("is hidden on %s", (path) => {
    page(path); expect(screen.queryByTestId("floating-whatsapp")).not.toBeInTheDocument();
  });
  it("does not hide unrelated paths with a matching prefix", () => { page("/invoice-help"); expect(screen.getByTestId("floating-whatsapp")).toBeInTheDocument(); });
  it("uses contextual product messages and returns to general text when cleared", async () => {
    const clear = setPlantEnquiry("Plant link: https://qleaves.qa/plants/fern");
    page("/plants/fern"); expect(screen.getByTestId("floating-whatsapp")).toHaveAttribute("href", expect.stringContaining("plants%2Ffern"));
    clear(); await waitFor(() => expect(screen.getByTestId("floating-whatsapp")).toHaveAttribute("href", expect.stringContaining("QLeaves%20plants")));
  });
  it("provides an Arabic accessible label", () => {
    window.localStorage.setItem("test-language", "ar"); page("/ar");
    expect(screen.getByLabelText("تواصل مع QLeaves عبر واتساب")).toBeInTheDocument();
  });
  it("is not rendered on admin routes", () => { page("/admin/orders"); expect(screen.queryByTestId("floating-whatsapp")).not.toBeInTheDocument(); });
});
