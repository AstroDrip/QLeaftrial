import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: [
      "tests/catalogue-snapshot.test.ts",
      "tests/error-handler.test.ts",
      "tests/optional-settings.test.ts",
      "tests/pg-pool-unit.test.ts",
      "tests/product-image-storage.test.ts",
    ],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
