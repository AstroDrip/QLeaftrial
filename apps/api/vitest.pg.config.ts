import { defineConfig } from "vitest/config";
import { globSync } from "node:fs";
import { fileURLToPath } from "node:url";

const unitFiles = new Set([
  "tests/catalogue-snapshot.test.ts",
  "tests/error-handler.test.ts",
  "tests/optional-settings.test.ts",
  "tests/pg-pool-unit.test.ts",
  "tests/product-image-storage.test.ts",
]);
const apiRoot = fileURLToPath(new URL(".", import.meta.url));
const integrationFiles = globSync("tests/**/*.test.ts", { cwd: apiRoot })
  .map((file) => file.replaceAll("\\", "/"))
  .filter((file) => !unitFiles.has(file));

// Transaction, concurrency and idempotency tests against a real PostgreSQL instance.
// These checks exercise concurrent requests and transaction conflicts through the production driver.
export default defineConfig({
  test: {
    environment: "node",
    include: integrationFiles,
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
