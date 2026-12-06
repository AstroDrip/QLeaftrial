import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ThresholdProgressProvider } from "./provider";
import { FreeDeliveryProgress } from "./FreeDeliveryProgress";
import { createThresholdStore, freeDeliveryProgress, FREE_DELIVERY_TIMINGS } from "./free-delivery-store";

const copy = { label: "Reward progress", subject: "your reward", unlockedLead: "Unlocked", remainingLead: (amount: number) => `Add ${amount} more for`, note: "A configurable reward" };
afterEach(() => { cleanup(); vi.useRealTimers(); });
function Example({ total, threshold = 150, compact = false, mini = false }: { total: number; threshold?: number; compact?: boolean; mini?: boolean }) {
  return <ThresholdProgressProvider total={total} threshold={threshold} currency="USD" language="en" copy={copy}><FreeDeliveryProgress subtotalQar={total} compact={compact} mini={mini} placement="summary" /></ThresholdProgressProvider>;
}
describe("independent threshold progress", () => {
  it.each([[0, 150, 0, 150], [45, 150, 30, 105], [150, 150, 100, 0], [200, 150, 100, 0], [25, 50, 50, 25], [-5, 50, 0, 50]])("calculates total %s at threshold %s", (total, threshold, percent, remaining) => {
    expect(freeDeliveryProgress(total, threshold)).toEqual({ percent, remaining, unlocked: remaining === 0 });
  });
  it("rejects invalid thresholds and handles non-finite totals", () => {
    for (const value of [0, -1, Infinity, NaN]) expect(() => freeDeliveryProgress(10, value)).toThrow();
    expect(freeDeliveryProgress(NaN, 50).percent).toBe(0);
  });
  it("tracks quantity increases, decreases, item removal and the empty cart", () => {
    const { rerender } = render(<Example total={0} />);
    for (const [total, percent] of [[50, 33], [100, 67], [200, 100], [100, 67], [50, 33], [0, 0]]) {
      rerender(<Example total={total} />);
      expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", String(percent));
    }
    expect(screen.getByRole("status")).toHaveTextContent("Add 150 more for your reward");
  });
  it("supports compact/mini presentation and desktop summary without app providers", () => {
    const { rerender } = render(<Example total={25} threshold={50} compact mini />);
    expect(screen.getByTestId("free-delivery")).toHaveClass("free-delivery--mini");
    expect(screen.queryByText(copy.note)).not.toBeInTheDocument();
    rerender(<Example total={50} threshold={50} />);
    expect(screen.getByText(copy.note)).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "50 / 50 USD");
  });
  it("preserves celebration/collapse/flight timing and resets below threshold", () => {
    vi.useFakeTimers();
    const store = createThresholdStore();
    const view = (total: number) => <ThresholdProgressProvider total={total} threshold={20} currency="EUR" language="en" copy={copy} store={store}><FreeDeliveryProgress subtotalQar={total} /></ThresholdProgressProvider>;
    const { rerender } = render(view(10));
    rerender(view(20));
    expect(store.getState().phase).toBe("celebrate");
    act(() => vi.advanceTimersByTime(FREE_DELIVERY_TIMINGS.celebrateMs));
    expect(store.getState().phase).toBe("collapse");
    act(() => vi.advanceTimersByTime(FREE_DELIVERY_TIMINGS.collapseMs));
    expect(store.getState().phase).toBe("fly");
    act(() => vi.advanceTimersByTime(FREE_DELIVERY_TIMINGS.flyFallbackMs));
    expect(store.getState().phase).toBe("done");
    rerender(view(0));
    expect(store.getState().phase).toBe("progress");
  });
});
