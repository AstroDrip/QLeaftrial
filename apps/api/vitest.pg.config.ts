import { defineConfig } from "vitest/config";

// Transaction, concurrency and idempotency tests against a real PostgreSQL instance.
// These checks exercise concurrent requests and transaction conflicts through the production driver.
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/pg/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
    globalSetup: ["./tests/pg/global-setup.ts"],
    setupFiles: ["./tests/pg/use-pg-database.ts"],
  },
});
