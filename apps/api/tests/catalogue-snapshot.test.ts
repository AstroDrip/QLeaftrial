import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const executor = { query: vi.fn() };
  return {
    executor,
    transaction: vi.fn(),
    catalogueUpdatedAt: vi.fn(),
    readPublicProducts: vi.fn(),
    categoryOrderRows: vi.fn(),
  };
});

vi.mock("../src/lib/db-query.js", () => ({ transaction: mocks.transaction }));
vi.mock("../src/modules/products/public-product.repository.js", () => ({
  catalogueUpdatedAt: mocks.catalogueUpdatedAt,
  readPublicProducts: mocks.readPublicProducts,
  categoryOrderRows: mocks.categoryOrderRows,
}));

import { buildPublicCatalogue } from "../src/lib/catalogue.js";

const updatedAt = new Date("2026-12-21T12:00:00.000Z");
const product = {
  id: "snapshot-plant",
  slug: "snapshot-plant",
  name: "Snapshot Plant",
  nameAr: null,
  description: "A published plant.",
  descriptionAr: null,
  category: "indoor-plants",
  categoryAr: null,
  light: null,
  lightAr: null,
  priceQar: 0,
  featured: false,
  scientificName: null,
  searchAliases: null,
  careLevel: null,
  heightCm: null,
  sizeNote: null,
  sizeNoteAr: null,
  handlingNote: null,
  handlingNoteAr: null,
  watering: null,
  wateringAr: null,
  humidity: null,
  humidityAr: null,
  soil: null,
  soilAr: null,
  temperature: null,
  temperatureAr: null,
  createdAt: updatedAt,
  updatedAt,
  categories: [],
  media: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.executor.query.mockResolvedValue({ rows: [], rowCount: 0 });
  mocks.transaction.mockImplementation(async (operation: (executor: typeof mocks.executor) => Promise<unknown>) => operation(mocks.executor));
  mocks.catalogueUpdatedAt.mockResolvedValue(updatedAt);
  mocks.readPublicProducts.mockResolvedValue([product]);
  mocks.categoryOrderRows.mockResolvedValue([]);
});

describe("public catalogue snapshot consistency", () => {
  it("reads version, products and categories in one repeatable-read, read-only transaction", async () => {
    const catalogue = await buildPublicCatalogue();

    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.transaction.mock.calls[0][1]).toEqual({ isolation: "repeatable read" });
    expect(mocks.executor.query).toHaveBeenCalledTimes(1);
    expect(mocks.executor.query.mock.calls[0][0]).toBe("SET TRANSACTION READ ONLY");
    expect(mocks.catalogueUpdatedAt).toHaveBeenCalledWith(mocks.executor);
    expect(mocks.readPublicProducts).toHaveBeenCalledWith({}, "name", undefined, mocks.executor);
    expect(mocks.categoryOrderRows).toHaveBeenCalledWith(mocks.executor);
    expect(catalogue.version).toBe(updatedAt.toISOString());
    expect(catalogue.productCount).toBe(1);
    expect(catalogue.products[0].priceQar).toBe(0);
  });

  it("does not begin catalogue queries when the read-only transaction guard fails", async () => {
    mocks.executor.query.mockRejectedValueOnce(new Error("read-only setup failed"));

    await expect(buildPublicCatalogue()).rejects.toThrow("read-only setup failed");
    expect(mocks.catalogueUpdatedAt).not.toHaveBeenCalled();
    expect(mocks.readPublicProducts).not.toHaveBeenCalled();
    expect(mocks.categoryOrderRows).not.toHaveBeenCalled();
  });
});
