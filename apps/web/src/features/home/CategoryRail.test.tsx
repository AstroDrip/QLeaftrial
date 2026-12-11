import { act, cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CategoryRail, type RailItem } from "./CategoryRail";
const items: RailItem[] = ["Indoor", "Outdoor", "Garden"].map(name => ({ key: name, to: `/shop?category=${name}`, image: `/${name}.webp`, name }));
function renderRail() { return render(<MemoryRouter><CategoryRail items={items} headingId="cats" title="Shop by category" viewAll="View all" /></MemoryRouter>); }
afterEach(() => { cleanup(); vi.useRealTimers(); });
describe("CategoryRail", () => {
  it("shows each category once with a real destination and no slideshow controls", () => {
    renderRail(); const row = screen.getByRole("group", { name: "Shop by category" });
    expect(within(row).getAllByRole("link").map(link => link.getAttribute("href"))).toEqual(items.map(item => item.to));
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View all" })).toHaveAttribute("href", "/shop");
  });
  it("is keyboard reachable and never scrolls itself", () => {
    vi.useFakeTimers(); renderRail(); const row = screen.getByRole("group", { name: "Shop by category" });
    expect(row).toHaveAttribute("tabindex", "0"); row.focus(); expect(row).toHaveFocus();
    const before = row.scrollLeft; act(() => { vi.advanceTimersByTime(12000); }); expect(row.scrollLeft).toBe(before);
  });
});
