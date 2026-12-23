import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { isStartingPrice, ProductPrice } from "../catalog/product-presentation";

describe("starting prices", () => {
  it("applies to outdoor plants only", () => {
    expect(isStartingPrice({ category: "trees", categoryParent: "outdoor" })).toBe(true);
    expect(isStartingPrice({ category: "office-plants", categoryParent: "indoor" })).toBe(false);
    expect(isStartingPrice({})).toBe(false);
  });

  it("reads From QAR, and never for an unset price", () => {
    const { rerender } = render(<ProductPrice priceQar={580} isArabic={false} from />);
    expect(screen.getByText("From QAR 580")).toBeTruthy();
    rerender(<ProductPrice priceQar={0} isArabic={false} from />);
    expect(screen.getByText("Price coming soon")).toBeTruthy();
  });
});
