import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, Link, Outlet, RouterProvider } from "react-router-dom";
import { transferableAbortController } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StorefrontScrollRestoration } from "./StorefrontScrollRestoration";

let height = 4000;
let resized: ResizeObserverCallback;
let y = 0;
const scroll = vi.fn((options: ScrollToOptions | number, top?: number) => {
  y = Math.min(typeof options === "number" ? top ?? 0 : options.top ?? 0, Math.max(0, height - 600));
  window.dispatchEvent(new Event("scroll"));
});
function setup() {
  const router = createMemoryRouter([{ element: <><StorefrontScrollRestoration /><Link to="/plants/b">Related plant</Link><Outlet /></>, children: [{ path: "*", element: <p>Route content</p> }] }], { initialEntries: ["/shop"] });
  render(<RouterProvider router={router} />);
  return router;
}
beforeEach(() => {
  sessionStorage.clear(); height = 4000; y = 0; scroll.mockClear();
  vi.stubGlobal("AbortController", transferableAbortController().constructor);
  vi.stubGlobal("ResizeObserver", class { constructor(callback: ResizeObserverCallback) { resized = callback; } observe() {} disconnect() {} });
  vi.spyOn(window, "scrollY", "get").mockImplementation(() => y);
  vi.spyOn(window, "scrollX", "get").mockReturnValue(0);
  vi.spyOn(window, "innerHeight", "get").mockReturnValue(600);
  vi.spyOn(document.documentElement, "scrollHeight", "get").mockImplementation(() => height);
  vi.stubGlobal("scrollTo", scroll);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe("history-entry storefront scrolling", () => {
  it("starts shop-to-product and product-to-related-product navigation at the top", async () => {
    const router = setup(); act(() => scroll({ top: 900 }));
    await act(async () => { await router.navigate("/plants/a"); }); expect(y).toBe(0);
    act(() => scroll({ top: 600 }));
    await act(async () => { fireEvent.click(screen.getByRole("link", { name: "Related plant" })); }); expect(y).toBe(0);
  });
  it("restores separate Back and Forward history entries", async () => {
    const router = setup(); act(() => scroll({ top: 900 }));
    await act(async () => { await router.navigate("/plants/a"); }); act(() => scroll({ top: 500 }));
    await act(async () => { await router.navigate(-1); }); expect(y).toBe(900);
    await act(async () => { await router.navigate(1); }); expect(y).toBe(500);
  });
  it("preserves filter updates, allows pagination smooth scrolling and resets fresh category links", async () => {
    const router = setup(); act(() => scroll({ top: 700 })); scroll.mockClear();
    await act(async () => { await router.navigate("/shop?q=plant", { state: { qleavesPreserveScroll: true }, preventScrollReset: true }); });
    expect(scroll).not.toHaveBeenCalled(); expect(y).toBe(700);
    await act(async () => { await router.navigate("/shop?q=plant&page=2", { state: { qleavesPreserveScroll: true } }); scroll({ top: 0, behavior: "smooth" }); });
    expect(scroll).toHaveBeenLastCalledWith({ top: 0, behavior: "smooth" });
    act(() => scroll({ top: 400 })); await act(async () => { await router.navigate("/shop?category=indoor"); }); expect(y).toBe(0);
  });
  it("waits for late content height, then restores once without following later refreshes", async () => {
    const router = setup(); act(() => scroll({ top: 1200 }));
    await act(async () => { await router.navigate("/plants/a"); });
    height = 700; scroll.mockClear();
    await act(async () => { await router.navigate(-1); }); expect(scroll).not.toHaveBeenCalled();
    height = 4000;
    await act(async () => { resized([], {} as ResizeObserver); await new Promise(resolve => setTimeout(resolve, 30)); }); expect(y).toBe(1200);
    scroll.mockClear(); height = 4500;
    await act(async () => { resized([], {} as ResizeObserver); await new Promise(resolve => setTimeout(resolve, 30)); }); expect(scroll).not.toHaveBeenCalled();
  });
  it("gives the visitor control when a pending restore is interrupted", async () => {
    const router = setup(); act(() => scroll({ top: 1200 }));
    await act(async () => { await router.navigate("/plants/a"); }); height = 700;
    await act(async () => { await router.navigate(-1); }); fireEvent.wheel(window); scroll.mockClear(); height = 4000;
    await act(async () => { resized([], {} as ResizeObserver); await new Promise(resolve => setTimeout(resolve, 30)); }); expect(scroll).not.toHaveBeenCalled();
  });
});
