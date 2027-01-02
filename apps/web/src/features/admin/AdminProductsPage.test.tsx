import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminProductsPage } from "./AdminProductsPage";
import { createHash } from "node:crypto";
import { adminApi, type AdminPhoto } from "./admin-api";
import { installPagedFakes } from "./test-pages";
import { ProductCategoryEditor } from "./ProductCategoryEditor";
import { blogRequest } from "../blog/blog-api";

// Cropper geometry/gestures require a real browser; this mock checks metadata submission only.
vi.mock("./PhotoFramingEditor", () => ({ PhotoFramingEditor: ({ photo, onSave }: { photo: AdminPhoto; onSave: (crop: unknown, expected: string | null) => void }) => <section aria-label="Adjust card photo"><img src={photo.url} alt={photo.altText} /><button type="button">Zoom in</button><button type="button" onClick={() => onSave({ x: 0.1, y: 0.1, width: 0.5, height: 0.5 }, photo.catalogueCrop ?? null)}>Apply framing</button></section> }));

vi.mock("../blog/blog-api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../blog/blog-api")>()), blogRequest: vi.fn() }));

vi.mock("./admin-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./admin-api")>()),
  adminApi: {
    login: vi.fn(), session: vi.fn(), logout: vi.fn(), products: vi.fn(), updateProduct: vi.fn(), replaceProductImage: vi.fn(), createProduct: vi.fn(), createProductWithImage: vi.fn(),
    addPhoto: vi.fn(), replacePhoto: vi.fn(), removePhoto: vi.fn(), reorderPhotos: vi.fn(), describePhoto: vi.fn(),
    productsPage: vi.fn(), ordersPage: vi.fn(), invoicesPage: vi.fn(), order: vi.fn(), clearOrderTab: vi.fn(), careTemplates: vi.fn(),
  },
}));

const photo = (key: string, extra: Partial<AdminPhoto> = {}): AdminPhoto => ({ key, url: `/${key}.webp`, detailUrl: `/${key}-detail.webp`, altText: `Monstera ${key}`, width: 640, height: 640, contentHash: null, ...extra });

const product = {
  id: "plant-1", slug: "monstera", name: "Monstera", category: "Indoor",
  description: "A lovely plant for your home.", light: "Bright indirect",
  priceQar: 180, image: null,
};

function fillNewPlantForm(altText = "Fern in a pot") {
  const form = screen.getByRole("button", { name: "Add plant" }).closest("form")!;
  const fields = within(form);
  for (const [label, value] of [
    ["Name", "Fern"], ["Arabic name", "سرخس"],
    ["Description", "A green fern in a pot."], ["Arabic description", "نبات سرخس أخضر في أصيص."],
  ]) {
    fireEvent.change(fields.getByLabelText(label, { exact: true }), { target: { value } });
  }
  if (altText) {
    (fields.getByText("Photo accessibility (optional)").parentElement as HTMLDetailsElement).open = true;
    fireEvent.change(fields.getByLabelText("Image alt text", { exact: true }), { target: { value: altText } });
  }
  expect(fields.queryByLabelText("Cost (QAR)", { exact: true })).not.toBeInTheDocument();
  return form;
}

async function expandProduct(name = "Monstera") {
  const button = await screen.findByRole("button", { name: `Expand options for ${name}` });
  fireEvent.click(button);
  expect(button).toHaveAttribute("aria-expanded", "true");
}

async function openMedia(name = "Monstera") {
  fireEvent.click(await screen.findByRole("button", { name: `Manage photos for ${name}` }));
}

function selectSection(label: "General" | "Media" | "Care") {
  fireEvent.click(screen.getByRole("button", { name: label }));
}

function openGroup(label: string) {
  const details = screen.getByText(label).parentElement as HTMLDetailsElement;
  details.open = true;
  fireEvent(details, new Event("toggle"));
}

describe("AdminProductsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(adminApi.products).mockResolvedValue([product]);
    installPagedFakes(adminApi);
    vi.mocked(adminApi.updateProduct).mockImplementation(async (_id, patch) => ({ ...product, ...patch }));
  });
  afterEach(async () => {
    await vi.runOnlyPendingTimersAsync();
    cleanup();
    vi.useRealTimers();
  });

  it("keeps category confirmation visible after save and retains a failed draft", async () => {
    const assignment = { slug: "indoor-premium", ownerPriority: true, sortOrder: 2 };
    vi.mocked(blogRequest).mockResolvedValueOnce(assignment).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ saved: true });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><ProductCategoryEditor productId="plant-1" sortOrder={2} ownerPriority /></QueryClientProvider>);
    expect(blogRequest).not.toHaveBeenCalled();
    const disclosure = screen.getByText("Category and display order").closest("details")!;
    disclosure.open = true;
    fireEvent(disclosure, new Event("toggle"));
    const order = await screen.findByLabelText("Display order");
    await waitFor(() => expect(order).toHaveValue(2));
    const categorySelect = screen.getByLabelText("Category");
    expect(within(categorySelect).getByRole("option", { name: "Indoor Plants / Bougainvillea" })).toBeInTheDocument();
    fireEvent.change(order, { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Save category" }));
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(order).toHaveValue(0);
    expect(disclosure.open).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Save category" }));
    expect(await screen.findByText("Category and order saved")).toBeVisible();
    expect(disclosure.open).toBe(false);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(blogRequest).toHaveBeenLastCalledWith("/admin/product-category/plant-1", expect.objectContaining({ method: "PUT", body: JSON.stringify({ slug: "indoor-premium", ownerPriority: true, sortOrder: 0 }) }));
  });

  it("offers Bougainvillea when creating a new product", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><AdminProductsPage /></QueryClientProvider>);
    await screen.findByText("Monstera");
    fireEvent.click(screen.getByRole("button", { name: "+ New plant" }));
    const form = screen.getByRole("button", { name: "Add plant" }).closest("form")!;
    const categorySelect = within(form).getByLabelText("Category");
    expect(within(categorySelect).getByRole("option", { name: "Bougainvillea" })).toBeInTheDocument();
  });

  it("shows saved order on a collapsed product card without loading the category editor", async () => {
    vi.mocked(adminApi.products).mockResolvedValue([{ ...product, assignedCategory: "indoor-premium", categorySortOrder: 0, categoryOwnerPriority: true }]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><AdminProductsPage /></QueryClientProvider>);
    const order = await screen.findByText("Order: Auto (0)");
    expect(order).toBeVisible();
    expect(order.closest("details")).not.toHaveAttribute("open");
    expect(client.getQueryState(["admin", "product-category", product.id])?.fetchStatus).toBe("idle");
    expect(screen.getByRole("link", { name: "View product" })).toHaveAttribute("href", "/plants/monstera");
  });

  it("saves a price only when its Save button is pressed", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<QueryClientProvider client={client}><AdminProductsPage /></QueryClientProvider>);

    await expandProduct();
    const price = await screen.findByRole("spinbutton", { name: /monstera price/i });
    await user.clear(price);
    await user.type(price, "205");
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(adminApi.updateProduct).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Save price for Monstera" }));

    await waitFor(() => expect(adminApi.updateProduct).toHaveBeenCalledWith("plant-1", { priceQar: 205 }));
    expect(await screen.findByText("Saved", { exact: true })).toBeInTheDocument();
  });

  it("does not turn a temporarily empty price into zero", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<QueryClientProvider client={client}><AdminProductsPage /></QueryClientProvider>);
    await expandProduct();
    const price = await screen.findByRole("spinbutton", { name: /monstera price/i });
    vi.mocked(adminApi.updateProduct).mockClear();
    await user.clear(price);
    await user.tab();
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(adminApi.updateProduct).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Save price for Monstera" }));
    expect(adminApi.updateProduct).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/must be a non-negative whole number/i);
  });

  it("keeps a failed field visible after a different field saves", async () => {
    let saved = { ...product, published: true };
    vi.mocked(adminApi.products).mockImplementation(async () => [saved]);
    vi.mocked(adminApi.updateProduct).mockImplementation(async (_id, patch) => {
      if (patch.priceQar !== undefined) throw new Error("offline");
      if (patch.published !== undefined) saved = { ...saved, published: patch.published };
      return saved;
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<QueryClientProvider client={client}><AdminProductsPage /></QueryClientProvider>);
    await expandProduct();
    const price = await screen.findByRole("spinbutton", { name: /monstera price/i });
    await user.clear(price); await user.type(price, "210{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(/price save failed/i);
    expect(price).toHaveValue(210);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Published"})); });
    await waitFor(() => expect(adminApi.updateProduct).toHaveBeenCalledWith("plant-1", { published: false }));
    expect(await within(price.closest("li")!).findByRole("button", { name: "Unpublished" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/price save failed/i);
    expect(price).toHaveValue(210);
  });

  it("shows a compact product summary and reveals the description and care fields on demand", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><AdminProductsPage /></QueryClientProvider>);
    expect(await screen.findByRole("heading", { level: 2, name: "Monstera" })).toBeInTheDocument();
    expect(screen.queryByLabelText(/monstera english description/i)).not.toBeInTheDocument();
    expect(screen.queryByText("A lovely plant for your home.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Published" })).toBeInTheDocument();
    expect(screen.getByRole("spinbutton", { name: /monstera price/i })).toBeVisible();
    await expandProduct();
    expect(screen.getByRole("spinbutton", { name: /monstera price/i })).toBeVisible();
    expect(screen.getByRole("textbox", { name: /monstera english description/i })).toHaveValue("A lovely plant for your home.");
    selectSection("Care");
    expect(screen.getByRole("textbox", { name: /monstera english light/i })).toHaveValue("Bright indirect");
    expect(screen.queryByRole("textbox", { name: /monstera english description/i })).not.toBeInTheDocument();
  });

  it("edits the name in place without opening the full product editor", async () => {
    renderPage();
    expect(screen.queryByRole("textbox", { name: "Product name" })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: /^Monstera$/ }));
    const field = screen.getByRole("textbox", { name: "Product name" });
    fireEvent.change(field, { target: { value: "Monstera deliciosa" } });
    await act(async () => { fireEvent.submit(field.closest("form")!); });
    expect(adminApi.updateProduct).toHaveBeenCalledWith("plant-1", { name: "Monstera deliciosa" });
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Product name" })).not.toBeInTheDocument());
  });

  it("hands one selected image to the upload workflow and disables duplicate submission", async () => {
    vi.mocked(adminApi.createProductWithImage).mockImplementation(() => new Promise(() => {}));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><AdminProductsPage /></QueryClientProvider>);
    await screen.findByText("Monstera");
    expect(screen.queryByLabelText(/plant photos/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "+ New plant" }));
    const imageInput = screen.getByLabelText(/plant photos/i);
    const file = new File(["image"], "fern.png", { type: "image/png" });
    await act(async () => {
      fireEvent.change(imageInput, { target: { files: [file] } });
    });
    expect(await screen.findByAltText("Selected photo 1")).toBeInTheDocument();

    const form = fillNewPlantForm();
    const submit = within(form).getByRole("button", { name: "Add plant" });
    await act(async () => { fireEvent.click(submit); });

    await waitFor(() => expect(adminApi.createProductWithImage).toHaveBeenCalledOnce());
    expect(vi.mocked(adminApi.createProductWithImage).mock.calls[0]?.[0]).toEqual(expect.objectContaining({ name: "Fern", imageAltText: "Fern in a pot" }));
    expect(vi.mocked(adminApi.createProductWithImage).mock.calls[0]?.[1]).toBe(file);
    const adding = await screen.findByRole("button", { name: "Adding…" });
    expect(adding).toBeDisabled();
    fireEvent.click(adding);
    expect(adminApi.createProductWithImage).toHaveBeenCalledOnce();
  });

  it("frames a new plant photo locally and passes crop metadata only when submitting", async () => {
    vi.mocked(adminApi.createProductWithImage).mockResolvedValue({ ...product, id: "framed-fern", name: "Fern" });
    renderPage();
    await screen.findByText("Monstera");
    fireEvent.click(screen.getByRole("button", { name: "+ New plant" }));
    const file = new File(["image"], "fern.png", { type: "image/png" });
    await act(async () => { fireEvent.change(screen.getByLabelText(/plant photos/i), { target: { files: [file] } }); });
    await screen.findByAltText("Selected photo 1");
    const form = fillNewPlantForm();
    fireEvent.click(screen.getByRole("button", { name: "Frame photo 1" }));
    const editor = within(screen.getByRole("region", { name: "Adjust card photo" }));
    const image = editor.getByRole("img");
    Object.defineProperties(image, { naturalWidth: { value: 640 }, naturalHeight: { value: 480 } });
    fireEvent.load(image);
    expect(within(form).getByRole("button", { name: "Add plant" })).toBeDisabled();
    fireEvent.click(editor.getByRole("button", { name: "Zoom in" }));
    fireEvent.click(editor.getByRole("button", { name: "Apply framing" }));
    expect(adminApi.createProductWithImage).not.toHaveBeenCalled();
    await act(async () => { fireEvent.submit(form); });
    await waitFor(() => expect(adminApi.createProductWithImage).toHaveBeenCalledOnce());
    const args = vi.mocked(adminApi.createProductWithImage).mock.calls[0]!;
    expect(args[1]).toBe(file);
    expect(args[4]).toMatchObject({ x: expect.any(Number), y: expect.any(Number), width: expect.any(Number), height: expect.any(Number) });
    expect(args[4]!.width).toBeLessThan(.75);
  });

  it("automatically uses the plant name for photo alt text without asking for a slug or SKU", async () => {
    vi.mocked(adminApi.createProductWithImage).mockResolvedValue({ ...product, id: "new-fern", name: "Fern" });
    renderPage();
    await screen.findByText("Monstera");
    fireEvent.click(screen.getByRole("button", { name: "+ New plant" }));
    const file = new File(["image"], "fern.png", { type: "image/png" });
    await act(async () => { fireEvent.change(screen.getByLabelText(/plant photos/i), { target: { files: [file] } }); });
    expect(await screen.findByAltText("Selected photo 1")).toBeInTheDocument();
    const form = fillNewPlantForm("");
    expect(within(form).queryByLabelText("Slug")).not.toBeInTheDocument();
    expect(within(form).queryByLabelText("SKU")).not.toBeInTheDocument();
    expect(within(form).getByLabelText("Image alt text")).not.toBeRequired();
    await act(async () => { fireEvent.submit(form); });
    await waitFor(() => expect(adminApi.createProductWithImage).toHaveBeenCalledOnce());
    expect(vi.mocked(adminApi.createProductWithImage).mock.calls[0]?.[0]).toMatchObject({ name: "Fern", imageAltText: "Fern" });
    expect(vi.mocked(adminApi.createProductWithImage).mock.calls[0]?.[0]).not.toHaveProperty("slug");
    expect(adminApi.createProduct).not.toHaveBeenCalled();
  });

  it("saves only the changed English details", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><AdminProductsPage /></QueryClientProvider>);

    await expandProduct();
    const name = screen.getByRole("textbox", { name: /monstera english name/i });
    fireEvent.change(name, { target: { value: "Monstera Deliciosa" } });
    selectSection("Care");
    fireEvent.change(screen.getByRole("textbox", { name: /monstera english light/i }), { target: { value: "" } });
    const light = screen.getByRole("textbox", { name: /monstera english light/i });
    await act(async () => { fireEvent.submit(light.closest("form")!); });
    expect(adminApi.updateProduct).toHaveBeenCalledWith("plant-1", { light: null });
    selectSection("General");
    expect(name).toHaveValue("Monstera Deliciosa");
    await act(async () => { fireEvent.submit(name.closest("form")!); });
    expect(adminApi.updateProduct).toHaveBeenLastCalledWith("plant-1", { name: "Monstera Deliciosa" });
    expect(within(screen.getByRole("region", { name: "General" })).getByText("Details saved")).toBeInTheDocument();
  });

  it("cancels detail changes without saving, leaving the quick price and photos available", async () => {
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AdminProductsPage /></QueryClientProvider>);
    await expandProduct();
    fireEvent.change(screen.getByRole("textbox", { name: /monstera english name/i }), { target: { value: "Unsaved name" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(adminApi.updateProduct).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Monstera" })).toBeInTheDocument();
    expect(screen.getByRole("spinbutton", { name: /monstera price/i })).toHaveValue(180);
    expect(screen.getByRole("textbox", { name: /monstera english name/i })).toHaveValue("Monstera");
  });

  const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AdminProductsPage /></QueryClientProvider>);
  const withPhotos = (...keys: string[]) => vi.mocked(adminApi.products).mockResolvedValue([{ ...product, photos: keys.map((key) => photo(key)) }]);

  it.each([{ label: "missing photos field", photos: undefined }, { label: "empty photos array", photos: [] as AdminPhoto[] }])("adds the first photo to an existing product ($label)", async ({ photos }) => {
    vi.mocked(adminApi.products).mockResolvedValue([{ ...product, photos, image: null }]);
    vi.mocked(adminApi.addPhoto).mockImplementation(async () => {
      const updated = { ...product, photos: [photo("first")], image: { url: "/first.webp", altText: "Monstera first" } };
      // The list endpoint must reflect a successful upload when completeness counts are refreshed.
      vi.mocked(adminApi.products).mockResolvedValue([updated]);
      return updated;
    });
    renderPage();
    await openMedia();
    const card = (await screen.findByRole("heading", { name: "Monstera", level: 2 })).closest("li")!;
    const editor = within(within(card).getByTestId("product-photos-editor"));
    expect(within(card).getByText("0 of 3 photos")).toBeInTheDocument();
    const slots = editor.getAllByRole("button", { name: "Add photo (Monstera)" });
    expect(slots).toHaveLength(3);
    for (const slot of slots) expect(slot).toBeEnabled();
    const input = editor.getByLabelText("Monstera: Add photo") as HTMLInputElement;
    const click = vi.spyOn(input, "click");
    fireEvent.click(slots[0]);
    expect(click).toHaveBeenCalledOnce();

    const file = new File(["image"], "first.png", { type: "image/png" });
    await act(async () => { fireEvent.change(input, { target: { files: [file] } }); });
    await waitFor(() => expect(adminApi.addPhoto).toHaveBeenCalledWith("plant-1", file, "Monstera", expect.any(Function)));
    expect(adminApi.addPhoto).toHaveBeenCalledOnce();
    await waitFor(() => expect(vi.mocked(adminApi.products).mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(await editor.findByRole("button", { name: "Photo 1 of 1 (Main)" })).toHaveAttribute("aria-pressed", "true");
    expect(editor.getAllByRole("button", { name: "Add photo (Monstera)" })).toHaveLength(2);
    expect(within(card).getByText("1 of 3 photos")).toBeInTheDocument();
    expect(adminApi.createProduct).not.toHaveBeenCalled();
    expect(adminApi.createProductWithImage).not.toHaveBeenCalled();
  });

  it("adds a second photo from an empty slot", async () => {
    withPhotos("a");
    vi.mocked(adminApi.addPhoto).mockResolvedValue({ ...product, photos: [photo("a"), photo("b")] });
    renderPage();
    await openMedia();
    const [add] = await screen.findAllByRole("button", { name: "Add photo (Monstera)" });
    const input = screen.getByLabelText("Monstera: Add photo") as HTMLInputElement;
    const click = vi.spyOn(input, "click");
    fireEvent.click(add);
    expect(click).toHaveBeenCalled();
    expect(screen.getByText("1 of 3 photos")).toBeInTheDocument();

    const file = new File(["image"], "monstera.png", { type: "image/png" });
    await act(async () => { fireEvent.change(input, { target: { files: [file] } }); });

    await waitFor(() => expect(adminApi.addPhoto).toHaveBeenCalledWith("plant-1", file, "Monstera", expect.any(Function)));
    expect(await screen.findByRole("button", { name: "Photo 2 of 2" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("2 of 3 photos")).toBeInTheDocument();
  });

  it("rejects unsupported photo files before uploading", async () => {
    withPhotos("a");
    renderPage();
    await openMedia();
    await screen.findAllByRole("button", { name: "Add photo (Monstera)" });
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Monstera: Add photo"), { target: { files: [new File(["x"], "notes.pdf", { type: "application/pdf" })] } });
    });
    expect(adminApi.addPhoto).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/choose a png/i);
  });

  it("refuses a photo that is already on the product before uploading it", async () => {
    const hash = createHash("sha256").update("image").digest("hex");
    vi.mocked(adminApi.products).mockResolvedValue([{ ...product, photos: [photo("a", { contentHash: hash })] }]);
    renderPage();
    await openMedia();
    await screen.findAllByRole("button", { name: "Add photo (Monstera)" });
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Monstera: Add photo"), { target: { files: [new File(["image"], "again.png", { type: "image/png" })] } });
    });
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("This photo is already on this product."));
    expect(adminApi.addPhoto).not.toHaveBeenCalled();
  });

  it("makes a photo the main one and moves photos with buttons", async () => {
    withPhotos("a", "b", "c");
    vi.mocked(adminApi.reorderPhotos).mockImplementation(async (_id, keys) => ({ ...product, photos: keys.map((key) => photo(key)) }));
    renderPage();
    await openMedia();
    expect(await screen.findByRole("button", { name: "Make main" })).toBeDisabled();
    expect(screen.getByText("3 of 3 photos")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Photo 3 of 3" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Make main" })); });
    expect(adminApi.reorderPhotos).toHaveBeenCalledWith("plant-1", ["c", "a", "b"]);
    // The moved photo stays selected, now in first place.
    expect(await screen.findByRole("button", { name: "Photo 1 of 3 (Main)" })).toHaveAttribute("aria-pressed", "true");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Move later" })); });
    expect(adminApi.reorderPhotos).toHaveBeenLastCalledWith("plant-1", ["a", "c", "b"]);
  });

  it("chooses a photo by its tile without changing their order, and gives each tile its own tools", async () => {
    withPhotos("a", "b", "c");
    renderPage();
    await openMedia();
    const second = await screen.findByRole("button", { name: "Photo 2 of 3" });
    fireEvent.click(second);
    expect(second).toHaveAttribute("aria-pressed", "true");
    // The chosen tile's tools carry the plain names; the others say which photo they act on.
    expect(screen.getByRole("button", { name: "Make main" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Adjust card photo: Photo 3 of 3" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Make main: Photo 1 of 3" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Remove: Photo 3 of 3" }));
    expect(screen.getByRole("group", { name: "Remove this photo?" })).toBeInTheDocument();
    expect(adminApi.reorderPhotos).not.toHaveBeenCalled();
    expect(adminApi.removePhoto).not.toHaveBeenCalled();
  });

  it("reorders photos by dragging one onto another", async () => {
    withPhotos("a", "b", "c");
    vi.mocked(adminApi.reorderPhotos).mockImplementation(async (_id, keys) => ({ ...product, photos: keys.map((key) => photo(key)) }));
    renderPage();
    await openMedia();
    const first = (await screen.findByRole("button", { name: "Photo 1 of 3 (Main)" })).closest("li")!;
    const last = screen.getByRole("button", { name: "Photo 3 of 3" }).closest("li")!;
    expect(first).toHaveAttribute("draggable", "true");
    await act(async () => { fireEvent.dragStart(first); });
    await act(async () => {
      fireEvent.dragOver(last);
      fireEvent.drop(last);
    });
    expect(adminApi.reorderPhotos).toHaveBeenCalledWith("plant-1", ["b", "c", "a"]);
  });

  it("removes a photo only after confirmation and never the last one", async () => {
    withPhotos("a", "b");
    vi.mocked(adminApi.removePhoto).mockResolvedValue({ ...product, photos: [photo("a")] });
    renderPage();
    await openMedia();
    fireEvent.click(await screen.findByRole("button", { name: "Photo 2 of 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(adminApi.removePhoto).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Yes, remove" })); });
    expect(adminApi.removePhoto).toHaveBeenCalledWith("plant-1", "b");
    expect(await screen.findByRole("button", { name: "Remove" })).toBeDisabled();
  });

  it("locks the photo editor while fingerprinting and ignores a second file selection", async () => {
    withPhotos("a", "b");
    vi.mocked(adminApi.replacePhoto).mockResolvedValue({ ...product, photos: [photo("a"), photo("b")] });
    renderPage();
    await openMedia();
    await screen.findByRole("button", { name: "Replace" });
    let finish!: (value: ArrayBuffer) => void;
    const file = new File(["new"], "new.png", { type: "image/png" });
    Object.defineProperty(file, "arrayBuffer", { value: () => new Promise<ArrayBuffer>(resolve => { finish = resolve; }) });
    const input = screen.getByLabelText("Monstera: Replace");
    fireEvent.change(input, { target: { files: [file] } });
    expect(screen.getByRole("button", { name: "Replace" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Photo 2 of 2" })).toBeDisabled();
    fireEvent.change(input, { target: { files: [new File(["other"], "other.png", { type: "image/png" })] } });
    expect(adminApi.replacePhoto).not.toHaveBeenCalled();
    await act(async () => { finish(new Uint8Array([1, 2, 3]).buffer); });
    await waitFor(() => expect(adminApi.replacePhoto).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Replace" })).toBeEnabled());
  });

  it("replaces the selected photo and saves its description", async () => {
    withPhotos("a", "b");
    vi.mocked(adminApi.replacePhoto).mockResolvedValue({ ...product, photos: [photo("a"), photo("b")] });
    vi.mocked(adminApi.describePhoto).mockResolvedValue({ ...product, photos: [photo("a"), photo("b", { altText: "Monstera leaf close-up" })] });
    renderPage();
    await openMedia();
    fireEvent.click(await screen.findByRole("button", { name: "Photo 2 of 2" }));
    const file = new File(["new"], "new.png", { type: "image/png" });
    await act(async () => { fireEvent.change(screen.getByLabelText("Monstera: Replace"), { target: { files: [file] } }); });
    await waitFor(() => expect(adminApi.replacePhoto).toHaveBeenCalledWith("plant-1", "b", file, "Monstera b", expect.any(Function)));

    openGroup("Photo accessibility");
    const description = await screen.findByLabelText("Photo description");
    fireEvent.change(description, { target: { value: "Monstera leaf close-up" } });
    await act(async () => { fireEvent.submit(description.closest("form")!); });
    expect(adminApi.describePhoto).toHaveBeenCalledWith("plant-1", "b", "Monstera leaf close-up");
  });

  it("switches a single card between English and Arabic without affecting other cards", async () => {
    vi.mocked(adminApi.products).mockResolvedValue([
      { ...product, nameAr: "مونستيرا", categoryAr: "داخلي" },
      { ...product, id: "plant-2", slug: "fern", name: "Fern", nameAr: "سرخس" },
    ]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><AdminProductsPage /></QueryClientProvider>);

    await expandProduct();
    const toggle = await screen.findByRole("group", { name: /monstera card language/i });
    fireEvent.click(within(toggle).getByRole("button", { name: "عربي" }));

    expect(screen.getByRole("heading", { level: 2, name: "مونستيرا" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Fern" })).toBeInTheDocument();
    expect(within(toggle).getByRole("button", { name: "عربي" })).toHaveAttribute("aria-pressed", "true");
  });

  it("edits humidity, soil and temperature in English and in Arabic", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><AdminProductsPage /></QueryClientProvider>);
    await expandProduct();
    selectSection("Care");
    expect(screen.getByText(/empty items are not shown to customers/i)).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: /monstera english humidity/i }), { target: { value: "Average room humidity" } });
    fireEvent.change(screen.getByRole("textbox", { name: /monstera english temperature/i }), { target: { value: "18 to 30 °C" } });
    await act(async () => { fireEvent.submit(screen.getByRole("textbox", { name: /monstera english soil/i }).closest("form")!); });
    expect(adminApi.updateProduct).toHaveBeenCalledWith("plant-1", { humidity: "Average room humidity", temperature: "18 to 30 °C" });

    const toggle = screen.getByRole("group", { name: /monstera card language/i });
    fireEvent.click(within(toggle).getByRole("button", { name: "عربي" }));
    selectSection("Care");
    const soil = await screen.findByRole("textbox", { name: /monstera arabic soil/i });
    fireEvent.change(soil, { target: { value: "خلطة جيدة التصريف" } });
    await act(async () => { fireEvent.submit(soil.closest("form")!); });
    expect(adminApi.updateProduct).toHaveBeenLastCalledWith("plant-1", { soilAr: "خلطة جيدة التصريف" });
  });

  it("edits height and size notes separately and refuses an impossible height", async () => {
    renderPage();
    await expandProduct();
    const height = screen.getByRole("spinbutton", { name: /monstera height/i });
    fireEvent.change(height, { target: { value: "0" } });
    await act(async () => { fireEvent.submit(height.closest("form")!); });
    expect(screen.getByText(/height must be a whole number/i)).toBeInTheDocument();
    expect(adminApi.updateProduct).not.toHaveBeenCalled();
    fireEvent.change(height, { target: { value: "150" } });
    await act(async () => { fireEvent.submit(height.closest("form")!); });
    expect(adminApi.updateProduct).toHaveBeenCalledWith("plant-1", { heightCm: 150 });
    selectSection("Care");
    const note = screen.getByRole("textbox", { name: /monstera english size note/i });
    fireEvent.change(note, { target: { value: "Tall floor plant" } });
    await act(async () => { fireEvent.submit(note.closest("form")!); });
    expect(adminApi.updateProduct).toHaveBeenLastCalledWith("plant-1", { sizeNote: "Tall floor plant" });
    expect(screen.queryByRole("combobox", { name: /pot included/i })).not.toBeInTheDocument();
  });

  it("retains translated drafts while switching languages and all three sections", async () => {
    renderPage();
    await expandProduct();
    const englishName = screen.getByRole("textbox", { name: /monstera english name/i });
    fireEvent.change(englishName, { target: { value: "Unsaved English name" } });
    fireEvent.click(screen.getByRole("button", { name: "عربي" }));
    fireEvent.change(screen.getByRole("textbox", { name: /monstera arabic name/i }), { target: { value: "مونستيرا جديدة" } });
    selectSection("Care");
    const soil = screen.getByRole("textbox", { name: /monstera arabic soil/i });
    fireEvent.change(soil, { target: { value: "تربة جيدة" } });
    selectSection("Media");
    expect(screen.queryByRole("group", { name: /monstera card language/i })).not.toBeInTheDocument();
    selectSection("General");
    expect(screen.getByRole("textbox", { name: /monstera arabic name/i })).toHaveValue("مونستيرا جديدة");
    fireEvent.click(screen.getByRole("button", { name: "EN" }));
    expect(screen.getByRole("textbox", { name: /monstera english name/i })).toHaveValue("Unsaved English name");
    selectSection("Care");
    fireEvent.click(screen.getByRole("button", { name: "عربي" }));
    expect(screen.getByRole("textbox", { name: /monstera arabic soil/i })).toHaveValue("تربة جيدة");
    expect(adminApi.updateProduct).not.toHaveBeenCalled();
  });

  it("warns about a product priced 0 QAR, which can still be published (customers see Price coming soon)", async () => {
    vi.mocked(adminApi.products).mockResolvedValue([{ ...product, priceQar: 0, published: false }]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><AdminProductsPage /></QueryClientProvider>);
    await expandProduct();
    expect(await screen.findByText(/price not set: customers see "price coming soon" and cannot order it/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unpublished" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "+ New plant" }));
    expect(screen.getByText(/at 0 qar the plant is saved unpublished/i)).toBeInTheDocument();
  });

  it("edits Arabic copy from a card shown in Arabic", async () => {
    vi.mocked(adminApi.products).mockResolvedValue([{ ...product, nameAr: null }]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><AdminProductsPage /></QueryClientProvider>);

    await expandProduct();
    const toggle = await screen.findByRole("group", { name: /monstera card language/i });
    fireEvent.click(within(toggle).getByRole("button", { name: "عربي" }));
    expect(screen.getByText(/no arabic copy yet/i)).toBeInTheDocument();

    const name = screen.getByRole("textbox", { name: /monstera arabic name/i });
    fireEvent.change(name, { target: { value: "مونستيرا" } });
    await act(async () => {
      fireEvent.submit(name.closest("form")!);
    });

    expect(adminApi.updateProduct).toHaveBeenCalledWith("plant-1", { nameAr: "مونستيرا" });
  });

  it("toggles publishing from the status badge", async () => {
    // The list answers with what was last saved, as the server would.
    let saved: Awaited<ReturnType<typeof adminApi.updateProduct>> = { ...product, published: true } as never;
    vi.mocked(adminApi.updateProduct).mockImplementation(async (_id, patch) => (saved = { ...saved, ...patch }));
    vi.mocked(adminApi.products).mockImplementation(async () => [saved]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><AdminProductsPage /></QueryClientProvider>);

    const badge = await screen.findByRole("button", { name: "Published" });
    expect(badge).toHaveAttribute("aria-pressed", "true");
    // One press publishes or unpublishes, with no question asked.
    const ask = vi.spyOn(window, "confirm");
    ask.mockClear();
    await act(async () => { fireEvent.click(badge); });
    expect(ask).not.toHaveBeenCalled();

    expect(adminApi.updateProduct).toHaveBeenCalledWith("plant-1", { published: false });
    const unpublished = await screen.findByRole("button", { name: "Unpublished" });
    expect(unpublished).toHaveAttribute("aria-pressed", "false");
    expect(unpublished.closest("li")).toHaveClass("is-draft");

    await act(async () => { fireEvent.click(unpublished); });
    expect(adminApi.updateProduct).toHaveBeenLastCalledWith("plant-1", { published: true });
    expect(await screen.findByRole("button", { name: "Published" })).toBeInTheDocument();
  });

  it("creates a product with its first photo and then adds the others in order", async () => {
    vi.mocked(adminApi.createProductWithImage).mockResolvedValue({ ...product, id: "plant-9", name: "Fern", photos: [photo("a")] });
    vi.mocked(adminApi.addPhoto).mockResolvedValue({ ...product, id: "plant-9", name: "Fern", photos: [photo("a"), photo("b")] });
    renderPage();
    await screen.findByText("Monstera");
    fireEvent.click(screen.getByRole("button", { name: "+ New plant" }));
    const files = [new File(["one"], "one.png", { type: "image/png" }), new File(["two"], "two.png", { type: "image/png" })];
    await act(async () => { fireEvent.change(screen.getByLabelText(/plant photos/i), { target: { files } }); });
    expect(await screen.findByAltText("Selected photo 2")).toBeInTheDocument();
    const form = fillNewPlantForm();
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Add plant" })); });

    await waitFor(() => expect(adminApi.createProductWithImage).toHaveBeenCalledOnce());
    expect(vi.mocked(adminApi.createProductWithImage).mock.calls[0]?.[1]).toBe(files[0]);
    await waitFor(() => expect(adminApi.addPhoto).toHaveBeenCalledWith("plant-9", files[1], "Fern in a pot", expect.any(Function)));
    expect(adminApi.addPhoto).toHaveBeenCalledOnce();
  });

  it("refuses more than three photos or the same photo twice in the new-plant form", async () => {
    renderPage();
    await screen.findByText("Monstera");
    fireEvent.click(screen.getByRole("button", { name: "+ New plant" }));
    const input = screen.getByLabelText(/plant photos/i);
    const four = ["1", "2", "3", "4"].map((n) => new File([n], `${n}.png`, { type: "image/png" }));
    await act(async () => { fireEvent.change(input, { target: { files: four } }); });
    expect(await screen.findByRole("alert")).toHaveTextContent("Choose at most 3 photos.");
    const twice = [new File(["same"], "a.png", { type: "image/png" }), new File(["same"], "b.png", { type: "image/png" })];
    await act(async () => { fireEvent.change(input, { target: { files: twice } }); });
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("The same photo was chosen twice."));
  });

  it("edits featured and care details separately and filters by review status", async () => {
    const draft = { ...product, id: "plant-2", slug: "calathea", name: "Calathea Ornata", published: false, needsReview: true, reviewNote: "Confirm the variety" };
    vi.mocked(adminApi.products).mockResolvedValue([product, draft]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<QueryClientProvider client={client}><AdminProductsPage /></QueryClientProvider>);

    await expandProduct("Calathea Ornata");
    expect(await screen.findByText(/needs review: confirm the variety/i)).toBeVisible();
    await user.click(screen.getByRole("button", { name: /filters \(0\)/i }));
    await user.click(screen.getByRole("checkbox", { name: "Needs review" }));
    await screen.findByText("1 matching products");
    expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toContain("Calathea Ornata");
    expect(screen.queryByRole("heading", { name: "Monstera" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await screen.findByText("2 matching products");

    const card = screen.getByRole("heading", { name: "Monstera" }).closest("li")!;
    await expandProduct();
    await user.click(within(card).getByLabelText(/featured on the home page/i));
    await user.type(within(card).getByLabelText(/monstera botanical name/i), "Monstera deliciosa");
    await user.click(within(card).getByRole("button", { name: /save details/i }));

    expect(adminApi.updateProduct).toHaveBeenCalledWith("plant-1", { featured: true, scientificName: "Monstera deliciosa" });
    await user.click(within(card).getByRole("button", { name: "Care" }));
    await user.selectOptions(within(card).getByLabelText(/monstera care level/i), "easy");
    await user.click(within(card).getByRole("button", { name: /save details/i }));
    expect(adminApi.updateProduct).toHaveBeenLastCalledWith("plant-1", { careLevel: "easy" });
  });

  it("keeps an open product editor and its draft when a filter removes the product", async () => {
    vi.mocked(adminApi.products).mockResolvedValue([product]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<QueryClientProvider client={client}><AdminProductsPage /></QueryClientProvider>);
    await expandProduct();
    const description = screen.getByRole("textbox", { name: /monstera .*description/i });
    await user.clear(description);
    await user.type(description, "Unfinished product description");
    await user.click(screen.getByRole("button", { name: /filters \(0\)/i }));
    await user.selectOptions(screen.getByLabelText("Publication"), "unpublished");
    expect(await screen.findByText(/products being edited remain visible/i)).toBeInTheDocument();
    expect(description).toHaveValue("Unfinished product description");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Collapse options for Monstera" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Monstera" })).not.toBeInTheDocument());
  });
});

describe("care templates in the product editor", () => {
  it("copies both languages into an existing plant and saves them together", async () => {
    const blank = { light: null, lightAr: null, watering: null, wateringAr: null, humidity: null, humidityAr: null, soil: null, soilAr: null, temperature: null, temperatureAr: null, careLevel: null, handlingNote: null, handlingNoteAr: null };
    vi.mocked(adminApi.careTemplates).mockResolvedValue({ items: [{ ...blank, id: "t1", name: "Tropical", watering: "Once a week", wateringAr: "مرة أسبوعيا" }] });
    vi.mocked(adminApi.products).mockResolvedValue([product]);
    const update = vi.mocked(adminApi.updateProduct);
    update.mockReset().mockResolvedValue(product);
    const user = userEvent.setup();
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AdminProductsPage /></QueryClientProvider>);
    await expandProduct("Monstera");
    await user.click(screen.getByRole("button", { name: "Care" }));
    await screen.findByRole("option", { name: "Tropical" });
    await user.selectOptions(screen.getByLabelText("Choose a template"), "t1");
    await user.click(screen.getByRole("button", { name: "Apply template" }));
    expect(update).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Save details" }));
    expect(update).toHaveBeenCalledWith(product.id, { watering: "Once a week", wateringAr: "مرة أسبوعيا" });
  });
});

describe("unsaved product edits", () => {
  // This block sits outside the main suite, so clear whatever the block before left on screen.
  beforeEach(() => { cleanup(); });
  it("asks before closing the editor and before leaving the page, and keeps what was typed", async () => {
    vi.mocked(adminApi.products).mockResolvedValue([product]);
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    const user = userEvent.setup();
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AdminProductsPage /></QueryClientProvider>);
    await expandProduct("Monstera");
    const closer = () => screen.getByRole("button", { name: "Collapse options for Monstera" });
    const name = screen.getByRole("textbox", { name: /monstera english name/i });
    await user.type(name, " Gold");
    await user.click(closer());
    expect(ask).toHaveBeenCalled();
    expect(name).toBeVisible();
    const leaving = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);
    ask.mockReturnValue(true);
    await user.click(closer());
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    expect(name).toHaveValue("Monstera Gold");
  });
});
