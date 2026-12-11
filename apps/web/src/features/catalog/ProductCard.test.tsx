import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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
  useCartStore.setState({ items: [] });
  class Pointer extends MouseEvent { pointerId: number; pointerType: string; isPrimary: boolean; constructor(type: string, init: PointerEventInit) { super(type, init); this.pointerId = init.pointerId ?? 1; this.pointerType = init.pointerType ?? "mouse"; this.isPrimary = init.isPrimary ?? true; } }
  vi.stubGlobal("PointerEvent", Pointer);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const disclosure = (card: HTMLElement) => within(card).getByRole("button", { name: "Plant details" });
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
  it("allows a direct touch tap to navigate", () => {
    const { link } = setup(); fireEvent.pointerDown(link, touch); fireEvent.pointerUp(link, touch); fireEvent.click(link);
    expect(screen.getByRole("heading", { name: "Product page" })).toBeInTheDocument();
  });
  it("explicitly expands and collapses the touch disclosure without navigating", () => {
    const { card } = setup(); const button = disclosure(card);
    fireEvent.pointerDown(button, touch); fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("region", { name: "Plant details" })).toBeVisible();
    fireEvent.click(button); expect(button).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("heading", { name: "Product page" })).not.toBeInTheDocument();
  });
  it("closes the previous touch disclosure when another opens", () => {
    setup({}, true); const [first, second] = screen.getAllByRole("listitem");
    fireEvent.click(disclosure(first)); fireEvent.click(disclosure(second));
    expect(disclosure(first)).toHaveAttribute("aria-expanded", "false"); expect(disclosure(second)).toHaveAttribute("aria-expanded", "true");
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
    const { card } = setup(); fireEvent.click(disclosure(card));
    const button = screen.getByRole("button", { name: /add .* to cart/i }); fireEvent.click(button);
    expect(useCartStore.getState().items[0]?.quantity).toBe(1); expect(screen.queryByRole("heading", { name: "Product page" })).not.toBeInTheDocument();
  });
  it("does not invent missing descriptions or suitability from a name", () => {
    const { card } = setup({ description: "", placement: null, spaces: [] }); fireEvent.pointerEnter(card, { pointerType: "mouse" });
    expect(screen.queryByRole("region", { name: "Plant details", hidden: true })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Plant details" })).not.toBeInTheDocument();
  });
});
