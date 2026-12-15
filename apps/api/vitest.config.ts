import { defineConfig } from 'vitest/config';
export default defineConfig({test:{environment:'node',include:['tests/**/*.test.ts'],fileParallelism:false,testTimeout:60_000,hookTimeout:120_000,globalSetup:['./tests/pg/global-setup.ts'],setupFiles:['./tests/pg/use-pg-database.ts']}});
