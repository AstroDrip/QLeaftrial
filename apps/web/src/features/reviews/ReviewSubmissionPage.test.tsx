import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReviewSubmissionPage } from "./ReviewSubmissionPage";
import { reviewApi } from "./review-api";

vi.mock("./review-api", () => ({
  reviewApi: { list: vi.fn(), product: vi.fn(), inspectInvitation: vi.fn(), submitInvitation: vi.fn() },
}));

const TOKEN = "a".repeat(43);
const invitation = {
  products: [
    { slug: "house-plant", name: "House Plant", nameAr: null, imageUrl: "/plant.webp", quantity: 2 },
    { slug: "snake-plant", name: "Snake Plant", nameAr: null, imageUrl: "/snake.webp", quantity: 1 },
  ],
  customerName: "Aisha Al-Mansoori",
  expiresAt: "2027-06-01T00:00:00.000Z",
};

function renderPage(strict = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = <QueryClientProvider client={client}><MemoryRouter><ReviewSubmissionPage /></MemoryRouter></QueryClientProvider>;
  return render(strict ? <StrictMode>{page}</StrictMode> : page);
}

describe("guest review submission page", () => {
  beforeEach(() => {
    document.head.querySelectorAll("[data-qleaves-seo]").forEach(node => node.remove());
    window.history.replaceState({}, "", "/review");
    vi.mocked(reviewApi.inspectInvitation).mockReset();
    vi.mocked(reviewApi.submitInvitation).mockReset();
    vi.mocked(reviewApi.inspectInvitation).mockResolvedValue(invitation);
    vi.mocked(reviewApi.submitInvitation).mockResolvedValue({ id: "review-1", submitted: true });
  });
  afterEach(() => {
    cleanup();
    window.history.replaceState({}, "", "/");
  });

  it("requires the private purchase invitation and does not expose a public arbitrary-product form", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { name: "Your private review link is required" })).toBeInTheDocument();
    expect(reviewApi.inspectInvitation).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("reads a fragment token, removes it from browser history, and submits without a customer account", async () => {
    window.history.replaceState({}, "", `/review#token=${TOKEN}`);
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("House Plant")).toBeInTheDocument();
    expect(screen.getByText("Snake Plant")).toBeInTheDocument();
    expect(screen.getAllByRole("radiogroup")).toHaveLength(1);
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Submit review" })).toHaveLength(1);
    expect(reviewApi.inspectInvitation).toHaveBeenCalledWith(TOKEN);
    expect(window.location.hash).toBe("");
    await user.click(screen.getByRole("radio", { name: "5 stars" }));
    await user.type(screen.getByRole("textbox", { name: "Your review" }), "The plant arrived healthy and is growing new leaves.");
    await user.click(screen.getByRole("button", { name: "Submit review" }));

    expect(await screen.findByRole("heading", { name: "Thank you for your review" })).toBeInTheDocument();
    expect(reviewApi.submitInvitation).toHaveBeenCalledTimes(1);
    expect(reviewApi.submitInvitation).toHaveBeenCalledWith({ token: TOKEN, rating: 5, body: "The plant arrived healthy and is growing new leaves." });
  });

  it("retains the one-time invitation token when React Strict Mode replays effects", async () => {
    window.history.replaceState({}, "", `/review#token=${TOKEN}`);
    renderPage(true);

    expect(await screen.findByText("House Plant")).toBeInTheDocument();
    expect(reviewApi.inspectInvitation).toHaveBeenCalledTimes(1);
    expect(reviewApi.inspectInvitation).toHaveBeenCalledWith(TOKEN);
    expect(window.location.hash).toBe("");
  });

  it("shows a submission error and allows the customer to retry", async () => {
    window.history.replaceState({}, "", `/review#token=${TOKEN}`);
    vi.mocked(reviewApi.submitInvitation).mockRejectedValueOnce(new Error("Connection lost"));
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("House Plant");
    await user.click(screen.getByRole("radio", { name: "5 stars" }));
    await user.type(screen.getByRole("textbox", { name: "Your review" }), "The plant arrived healthy and is growing new leaves.");
    await user.click(screen.getByRole("button", { name: "Submit review" }));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Submit review" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Submit review" }));
    expect(await screen.findByRole("heading", { name: "Thank you for your review" })).toBeInTheDocument();
    expect(reviewApi.submitInvitation).toHaveBeenCalledTimes(2);
  });
});
