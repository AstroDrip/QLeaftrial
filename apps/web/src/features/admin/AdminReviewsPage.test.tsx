import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminReviewsPage } from "./AdminReviewsPage";
import { adminApi, type AdminReview } from "./admin-api";

vi.mock("./admin-api", () => ({
  adminApi: {
    reviews: vi.fn(),
    products: vi.fn(),
    updateReview: vi.fn(),
    deleteReview: vi.fn(),
    createReview: vi.fn(),
    moveReview: vi.fn(),
  },
}));

const review = (id: string, overrides: Partial<AdminReview> = {}): AdminReview => ({
  id,
  customerName: `Customer ${id}`,
  body: `Review text for customer ${id}, long enough to be valid.`,
  rating: 5,
  imageUrl: null,
  productId: null,
  orderItemId: null,
  verifiedPurchase: false,
  productName: null,
  reviewedAt: null,
  location: null,
  label: null,
  sortOrder: 0,
  published: true,
  createdAt: "2026-11-01T10:00:00.000Z",
  publicationConsentAt: null,
  publicationConsentBy: null,
  ...overrides,
});

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter><AdminReviewsPage /></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("AdminReviewsPage", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(adminApi.products).mockResolvedValue([
      { id: "p1", slug: "monstera", name: "Monstera", description: "A lovely plant.", category: "Indoor", light: null, priceQar: 100, published: true },
      { id: "p2", slug: "draft-plant", name: "Draft Plant", description: "A lovely plant.", category: "Indoor", light: null, priceQar: 0, published: false },
    ]);
  });
  afterEach(cleanup);

  it("shows an empty state and manual stories with reorder controls", async () => {
    vi.mocked(adminApi.reviews).mockResolvedValueOnce([]);
    const first = renderPage();
    expect(await screen.findByText(/no customer stories yet/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /add a story/i })).toBeInTheDocument();
    first.unmount();

    vi.mocked(adminApi.reviews).mockResolvedValue([review("a", { productName: "Monstera", location: "West Bay" }), review("b", { published: false })]);
    renderPage();
    const rows = await screen.findAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("Customer a")).toBeInTheDocument();
    expect(within(rows[0]).getByText("Manual story")).toBeInTheDocument();
    expect(within(rows[0]).getByText(/west bay · monstera/i)).toBeInTheDocument();
    expect(within(rows[1]).getByRole("button", { name: "Draft" })).toHaveAttribute("aria-pressed", "false");
    expect(within(rows[0]).getByRole("button", { name: "Move up" })).toBeInTheDocument();
    vi.mocked(adminApi.moveReview).mockResolvedValue(undefined);
    await userEvent.click(within(rows[0]).getByRole("button", { name: "Move up" }));
    expect(adminApi.moveReview).toHaveBeenCalledWith("a", "up");
  });

  it("publishes and unpublishes", async () => {
    vi.mocked(adminApi.reviews).mockResolvedValue([review("a"), review("b", { published: false })]);
    vi.mocked(adminApi.updateReview).mockResolvedValue(review("a"));
    const user = userEvent.setup();
    renderPage();
    const rows = await screen.findAllByRole("listitem");

    await user.click(within(rows[0]).getByRole("button", { name: "Published" }));
    expect(adminApi.updateReview).toHaveBeenCalledWith("a", { published: false });
    await user.click(within(rows[1]).getByRole("button", { name: "Draft" }));
    expect(adminApi.updateReview).toHaveBeenCalledWith("b", { published: true });
  });

  it("creates a manual draft and sends the recorded customer permission", async () => {
    vi.mocked(adminApi.reviews).mockResolvedValue([]);
    vi.mocked(adminApi.createReview).mockResolvedValue(review("new", { published: false, publicationConsentAt: "2026-12-01T00:00:00.000Z" }));
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Add a story" }));
    const form = screen.getByRole("form", { name: "Add a story" });
    await user.type(within(form).getByLabelText("Customer name"), "New customer");
    await user.type(within(form).getByLabelText(/Review text/), "This plant is thriving in my home and arrived carefully packaged.");
    await user.click(within(form).getByLabelText(/customer gave permission/i));
    await user.click(within(form).getByRole("button", { name: "Save" }));
    expect(adminApi.createReview).toHaveBeenCalledWith(expect.objectContaining({ customerName: "New customer", rating: 5, published: false, permissionConfirmed: true }));
  });

  it("asks twice before deleting", async () => {
    vi.mocked(adminApi.reviews).mockResolvedValue([review("a")]);
    vi.mocked(adminApi.deleteReview).mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderPage();
    const row = (await screen.findAllByRole("listitem"))[0];

    await user.click(within(row).getByRole("button", { name: "Delete" }));
    expect(adminApi.deleteReview).not.toHaveBeenCalled();
    await user.click(within(row).getByRole("button", { name: "Keep" }));
    expect(within(row).getByRole("button", { name: "Delete" })).toBeInTheDocument();

    await user.click(within(row).getByRole("button", { name: "Delete" }));
    await user.click(within(row).getByRole("button", { name: "Confirm delete" }));
    expect(adminApi.deleteReview).toHaveBeenCalledWith("a");
  });

  it("edits an existing story, links a product and can remove its photo", async () => {
    vi.mocked(adminApi.reviews).mockResolvedValue([review("a", { imageUrl: "data:image/png;base64,AAAA" })]);
    vi.mocked(adminApi.updateReview).mockResolvedValue(review("a"));
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Edit review" }));
    const form = screen.getByRole("form", { name: /edit review/i });
    await user.selectOptions(within(form).getByLabelText(/product/i), "p1");
    await user.click(within(form).getByRole("button", { name: /remove photo/i }));
    await user.click(within(form).getByRole("button", { name: "Save" }));

    expect(adminApi.updateReview).toHaveBeenCalledWith("a", expect.objectContaining({ productId: "p1", removeImage: true, published: true }));
  });

  it("locks a verified review to its purchased product while allowing other edits", async () => {
    const verified = review("verified", { productId: "p1", productName: "Monstera", orderItemId: "order-item-real", verifiedPurchase: true });
    vi.mocked(adminApi.reviews).mockResolvedValue([verified]);
    vi.mocked(adminApi.updateReview).mockResolvedValue(verified);
    const user = userEvent.setup();
    renderPage();
    const row = (await screen.findAllByRole("listitem"))[0];
    expect(within(row).getByText("Verified purchase")).toBeInTheDocument();
    await user.click(within(row).getByRole("button", { name: "Edit review" }));
    const form = screen.getByRole("form", { name: /edit review/i });
    expect(within(form).queryByRole("combobox")).not.toBeInTheDocument();
    expect(within(form).getByText(/purchased product \(locked\)/i)).toBeInTheDocument();
    await user.clear(within(form).getByLabelText("Customer name"));
    await user.type(within(form).getByLabelText("Customer name"), "Updated customer");
    await user.click(within(form).getByRole("button", { name: "Save" }));
    expect(adminApi.updateReview).toHaveBeenCalledWith("verified", expect.objectContaining({ productId: "p1", customerName: "Updated customer" }));
  });

});
