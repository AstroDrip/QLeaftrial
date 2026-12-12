import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductCard } from "./ProductCard";
import { useCartStore } from "../cart/cart-store";
import type { ProductSummary } from "./product-types";
vi.mock("../../app/route-modules", () => ({ prefetchRoute: vi.fn() }));
const product: ProductSummary = { id: "card", slug: "card", name: "Owner plant", description: "Owner-provided description.", category: "indoor-premium", light: null, priceQar: 100, image: null, placement: "indoor", spaces: ["desk"] };
function setup(extra: Partial<ProductSummary> = {}, second = false) {
  const view = render(<MemoryRouter><Routes><Route path="/" element={<ul><ProductCard product={{ ...product, ...extra }} orderingEnabled />{second ? <ProductCard product={{ ...product, id: "second", slug: "second", name: "Second plant" }} orderingEnabled /> : null}</ul>} /><Route path="/plants/card" element={<h1>Product page</h1>} /></Routes></MemoryRouter>);
  return { ...view, card: screen.getAllByRole("listitem")[0], link: screen.getByRole("link", { name: "Owner plant" }) };
}
const touch = { pointerId: 1, pointerType: "touch", isPrimary: true, clientX: 40, clientY: 40, button: 0 };
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("any-hover"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 200, bottom: 200, width: 200, height: 200, toJSON: () => ({}) });
  useCartStore.setState({ items: [] });
  class Pointer extends MouseEvent { pointerId: number; pointerType: string; isPrimary: boolean; constructor(type: string, init: PointerEventInit) { super(type, init); this.pointerId = init.pointerId ?? 1; this.pointerType = init.pointerType ?? "mouse"; this.isPrimary = init.isPrimary ?? true; } }
  vi.stubGlobal("PointerEvent", Pointer);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const hold = (card: HTMLElement) => { fireEvent.pointerDown(card, touch); act(() => vi.advanceTimersByTime(450)); };
describe("product card details", () => {
  it("reveals existing description and suitability below the photo and price on hover", () => {
    const { card } = setup(); fireEvent.pointerEnter(card, { pointerType: "mouse" });
    const details = screen.getByRole("region", { name: "Plant details" });
    expect(details).toHaveTextContent("Owner-provided description.");
    expect(details).toHaveTextContent("Indoors · Desk Plants");
    expect(card.querySelector(".product-card__visual")).not.toContainElement(details);
    expect(card.querySelector(".product-card__price")!.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.pointerLeave(card, { pointerType: "mouse" }); expect(details).not.toBeVisible();
  });
  it("ignores mouse-style hover events on touch-only devices", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const { card } = setup(); fireEvent.pointerEnter(card, { pointerType: "mouse" });
    expect(card).not.toHaveAttribute("data-details-open");
    hold(card); expect(card).toHaveAttribute("data-details-open", "true");
  });
  it("allows a direct touch tap to navigate", () => {
    const { link } = setup(); fireEvent.pointerDown(link, touch); fireEvent.pointerUp(link, touch); fireEvent.click(link);
    expect(screen.getByRole("heading", { name: "Product page" })).toBeInTheDocument();
  });
  it("holds details without a disclosure row, then suppresses release navigation", () => {
    const { card, link } = setup(); hold(card);
    expect(screen.queryByRole("button", { name: "Plant details" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Plant details" })).toBeVisible();
    fireEvent.pointerUp(link, touch); fireEvent.click(link);
    expect(screen.queryByRole("region", { name: "Plant details" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Product page" })).not.toBeInTheDocument();
    fireEvent.pointerDown(link, touch); fireEvent.pointerUp(link, touch); fireEvent.click(link);
    expect(screen.getByRole("heading", { name: "Product page" })).toBeInTheDocument();
  });
  it("closes the previous hold when another card opens", () => {
    setup({}, true); const [first, second] = screen.getAllByRole("listitem");
    hold(first); hold(second);
    expect(first).not.toHaveAttribute("data-details-open"); expect(second).toHaveAttribute("data-details-open", "true");
  });
  it("does not intercept a touch scroll or native context menu", () => {
    const { link } = setup(); expect(fireEvent.pointerDown(link, touch)).toBe(true);
    expect(fireEvent.pointerMove(link, { ...touch, clientY: 70 })).toBe(true);
    expect(fireEvent.contextMenu(link)).toBe(true); expect(screen.queryByRole("region", { name: "Plant details" })).not.toBeInTheDocument();
  });
  it("supports keyboard focus, Escape dismissal and ordinary keyboard navigation", () => {
    const { link } = setup(); act(() => link.focus()); expect(screen.getByRole("region", { name: "Plant details" })).toBeVisible();
    expect(link).toHaveAttribute("aria-describedby"); fireEvent.keyDown(link, { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Plant details" })).not.toBeInTheDocument(); fireEvent.click(link);
    expect(screen.getByRole("heading", { name: "Product page" })).toBeInTheDocument();
  });
  it("keeps Add to Cart independent of the disclosure and link", () => {
    const { card } = setup(); hold(card);
    const button = screen.getByRole("button", { name: /add .* to cart/i }); fireEvent.click(button);
    expect(useCartStore.getState().items[0]?.quantity).toBe(1); expect(screen.queryByRole("heading", { name: "Product page" })).not.toBeInTheDocument();
  });
  it("does not invent missing descriptions or suitability from a name", () => {
    const { card } = setup({ description: "", placement: null, spaces: [] }); fireEvent.pointerEnter(card, { pointerType: "mouse" });
    expect(screen.queryByRole("region", { name: "Plant details", hidden: true })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Plant details" })).not.toBeInTheDocument();
  });
});
