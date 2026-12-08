import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductCard } from "./ProductCard";
import { CARD_HOLD_MS } from "./use-card-details";
import { useCartStore } from "../cart/cart-store";
import type { ProductSummary } from "./product-types";
vi.mock("../../app/route-modules", () => ({ prefetchRoute: vi.fn() }));
const product: ProductSummary = { id: "card", slug: "card", name: "Owner plant", description: "Owner-provided description.", category: "indoor-premium", light: null, priceQar: 100, stock: 3, inStock: true, image: null, placement: "indoor", spaces: ["desk"] };
function setup(extra: Partial<ProductSummary> = {}) {
  const view = render(<MemoryRouter><Routes><Route path="/" element={<ul><ProductCard product={{ ...product, ...extra }} orderingEnabled /></ul>} /><Route path="/plants/card" element={<h1>Product page</h1>} /></Routes></MemoryRouter>);
  return { ...view, card: screen.getByRole("listitem"), link: screen.getByRole("link", { name: "Owner plant" }) };
}
const touch = { pointerId: 1, pointerType: "touch", isPrimary: true, clientX: 40, clientY: 40, button: 0 };
beforeEach(() => {
  vi.useFakeTimers(); useCartStore.setState({ items: [] });
  class Pointer extends MouseEvent { pointerId: number; pointerType: string; isPrimary: boolean; constructor(type: string, init: PointerEventInit) { super(type, init); this.pointerId = init.pointerId ?? 1; this.pointerType = init.pointerType ?? "mouse"; this.isPrimary = init.isPrimary ?? true; } }
  vi.stubGlobal("PointerEvent", Pointer);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
describe("product card details", () => {
  it("reveals existing description and suitability on mouse hover, hides on leave", () => {
    const { card } = setup(); fireEvent.pointerEnter(card, { pointerType: "mouse" });
    expect(screen.getByRole("tooltip")).toHaveTextContent("Owner-provided description.");
    expect(screen.getByRole("tooltip")).toHaveTextContent("Indoors · Desk Plants");
    fireEvent.pointerLeave(card, { pointerType: "mouse" }); expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });
  it("allows a short touch tap to navigate", () => {
    const { link } = setup(); fireEvent.pointerDown(link, touch); act(() => vi.advanceTimersByTime(100)); fireEvent.pointerUp(link, touch); fireEvent.click(link);
    expect(screen.getByRole("heading", { name: "Product page" })).toBeInTheDocument();
  });
  it("reveals a deliberate hold only while held and consumes the resulting click", () => {
    const { link } = setup(); fireEvent.pointerDown(link, touch); act(() => vi.advanceTimersByTime(CARD_HOLD_MS));
    expect(screen.getByRole("tooltip")).toBeInTheDocument(); fireEvent.pointerUp(link, touch);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument(); fireEvent.click(link);
    expect(screen.queryByRole("heading", { name: "Product page" })).not.toBeInTheDocument();
    fireEvent.pointerDown(link, touch); fireEvent.pointerUp(link, touch); fireEvent.click(link);
    expect(screen.getByRole("heading", { name: "Product page" })).toBeInTheDocument();
  });
  it("cancels a pending hold on scroll movement without preventing pointer defaults", () => {
    const { link } = setup(); expect(fireEvent.pointerDown(link, touch)).toBe(true);
    expect(fireEvent.pointerMove(link, { ...touch, clientY: 70 })).toBe(true);
    act(() => vi.advanceTimersByTime(CARD_HOLD_MS + 100)); expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });
  it("cancels on pointercancel and prevents the held touch context menu", () => {
    const { link } = setup(); fireEvent.pointerDown(link, touch); act(() => vi.advanceTimersByTime(CARD_HOLD_MS));
    expect(fireEvent.contextMenu(link)).toBe(false); fireEvent.pointerCancel(link, touch);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });
  it("supports keyboard focus, Escape dismissal and ordinary keyboard navigation", () => {
    const { link } = setup(); act(() => link.focus()); expect(screen.getByRole("tooltip")).toBeInTheDocument();
    expect(link).toHaveAttribute("aria-describedby"); fireEvent.keyDown(link, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument(); fireEvent.keyDown(link, { key: "Enter" }); fireEvent.click(link);
    expect(screen.getByRole("heading", { name: "Product page" })).toBeInTheDocument();
  });
  it("keeps Add to Cart independent of the card hold and link", () => {
    const { card } = setup(); fireEvent.pointerEnter(card, { pointerType: "mouse" });
    const button = screen.getByRole("button", { name: /add .* to cart/i });
    fireEvent.pointerDown(button, touch); act(() => vi.advanceTimersByTime(CARD_HOLD_MS)); fireEvent.pointerUp(button, touch); fireEvent.click(button);
    expect(useCartStore.getState().items[0]?.quantity).toBe(1); expect(screen.queryByRole("heading", { name: "Product page" })).not.toBeInTheDocument();
  });
  it("does not invent missing descriptions or suitability from a name", () => {
    const { card } = setup({ description: "", placement: null, spaces: [] }); fireEvent.pointerEnter(card, { pointerType: "mouse" });
    expect(screen.queryByRole("tooltip", { hidden: true })).not.toBeInTheDocument();
  });
});
