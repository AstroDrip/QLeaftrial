import { first, rows } from "../src/lib/db-query.js";
import type { ProductRow, AdminUserRow } from "../src/lib/db-rows.js";
import { fixtureWrite, fixtureCount, attachAll, withMedia, insertFixture, requireRow, attachOne } from "./sql-fixtures.js";
import { closePool } from "../src/lib/pg-pool.js";
import argon2 from "argon2";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { seedDatabase } from "../scripts/seed";

describe("seedDatabase", () => {
  beforeEach(async () => {
    await fixtureWrite("DELETE FROM public.\"OrderItem\"",[]);
    await fixtureWrite("DELETE FROM public.\"Order\"",[]);
    await fixtureWrite("DELETE FROM public.\"Product\"",[]);
    await fixtureWrite("DELETE FROM public.\"AdminUser\"",[]);
  });

  afterAll(() => closePool());

  it("creates the plant catalogue and development admin", async () => {
    await seedDatabase();

    expect(await fixtureCount("SELECT count(*) FROM public.\"Product\"",[])).toBeGreaterThanOrEqual(6);
    const housePlant = await first<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",["house-plant"]);
    expect(housePlant).toMatchObject({
      slug: "house-plant",
      priceQar: 180,
      published: true,
    });
    expect(housePlant).not.toHaveProperty("arEnabled");
    expect(
      await first<AdminUserRow>("SELECT * FROM public.\"AdminUser\" WHERE \"email\" IS NOT DISTINCT FROM $1 LIMIT 1",["admin@qleaves.local"]),
    ).not.toBeNull();
  });

  it("uses bundled image files for every seeded product", async () => {
    await seedDatabase();

    const products = await attachAll(rows<ProductRow>("SELECT * FROM public.\"Product\"",[]),withMedia);

    for (const product of products) {
      for (const media of product.media) {
        expect(
          existsSync(fileURLToPath(new URL(`../../web/public${media.url}`, import.meta.url))),
          media.url,
        ).toBe(true);
      }
    }
  });

  it("restores the development password for an existing stale admin", async () => {
    await insertFixture("AdminUser",{
        email: "admin@qleaves.local",
        name: "Stale Admin",
        passwordHash: await argon2.hash("not-the-demo-password"),
      });

    await seedDatabase();

    const admin = await requireRow<AdminUserRow>("SELECT * FROM public.\"AdminUser\" WHERE \"email\" IS NOT DISTINCT FROM $1 LIMIT 1",["admin@qleaves.local"]);

    expect(await argon2.verify(admin.passwordHash, process.env.QLEAVES_ADMIN_SEED_PASSWORD!)).toBe(true);
  });

  it("refuses to seed PostgreSQL with the known development password", async () => {
    const previousProvider = process.env.QLEAVES_DATABASE_PROVIDER;
    const previousSeedPassword = process.env.QLEAVES_ADMIN_SEED_PASSWORD;
    process.env.QLEAVES_DATABASE_PROVIDER = "postgresql";
    delete process.env.QLEAVES_ADMIN_SEED_PASSWORD;

    try {
      await expect(seedDatabase()).rejects.toThrow(
        "QLEAVES_ADMIN_SEED_PASSWORD is required when seeding PostgreSQL",
      );
    } finally {
      process.env.QLEAVES_DATABASE_PROVIDER = previousProvider;
      if (previousSeedPassword === undefined) {
        delete process.env.QLEAVES_ADMIN_SEED_PASSWORD;
      } else {
        process.env.QLEAVES_ADMIN_SEED_PASSWORD = previousSeedPassword;
      }
    }
  });

  it("rejects the known local password when it is explicitly supplied for PostgreSQL", async () => {
    const previousProvider = process.env.QLEAVES_DATABASE_PROVIDER;
    const previousSeedPassword = process.env.QLEAVES_ADMIN_SEED_PASSWORD;
    process.env.QLEAVES_DATABASE_PROVIDER = "postgresql";
    process.env.QLEAVES_ADMIN_SEED_PASSWORD = "taimuomar";

    try {
      await expect(seedDatabase()).rejects.toThrow(
        "must not use the known local development password",
      );
    } finally {
      process.env.QLEAVES_DATABASE_PROVIDER = previousProvider;
      if (previousSeedPassword === undefined) {
        delete process.env.QLEAVES_ADMIN_SEED_PASSWORD;
      } else {
        process.env.QLEAVES_ADMIN_SEED_PASSWORD = previousSeedPassword;
      }
    }
  });

  it("rejects a weak PostgreSQL seed password", async () => {
    const previousProvider = process.env.QLEAVES_DATABASE_PROVIDER;
    const previousSeedPassword = process.env.QLEAVES_ADMIN_SEED_PASSWORD;
    process.env.QLEAVES_DATABASE_PROVIDER = "postgresql";
    process.env.QLEAVES_ADMIN_SEED_PASSWORD = "too-short";

    try {
      await expect(seedDatabase()).rejects.toThrow(
        "must contain at least 12 characters",
      );
    } finally {
      process.env.QLEAVES_DATABASE_PROVIDER = previousProvider;
      if (previousSeedPassword === undefined) {
        delete process.env.QLEAVES_ADMIN_SEED_PASSWORD;
      } else {
        process.env.QLEAVES_ADMIN_SEED_PASSWORD = previousSeedPassword;
      }
    }
  });

  it("uses the operator-supplied password when seeding PostgreSQL", async () => {
    const previousProvider = process.env.QLEAVES_DATABASE_PROVIDER;
    const previousSeedPassword = process.env.QLEAVES_ADMIN_SEED_PASSWORD;
    process.env.QLEAVES_DATABASE_PROVIDER = "postgresql";
    process.env.QLEAVES_ADMIN_SEED_PASSWORD = "a-production-only-password";

    try {
      await seedDatabase();
      const admin = await requireRow<AdminUserRow>("SELECT * FROM public.\"AdminUser\" WHERE \"email\" IS NOT DISTINCT FROM $1 LIMIT 1",["admin@qleaves.local"]);
      expect(
        await argon2.verify(admin.passwordHash, "a-production-only-password"),
      ).toBe(true);
      expect(await argon2.verify(admin.passwordHash, "taimuomar")).toBe(false);
    } finally {
      process.env.QLEAVES_DATABASE_PROVIDER = previousProvider;
      if (previousSeedPassword === undefined) {
        delete process.env.QLEAVES_ADMIN_SEED_PASSWORD;
      } else {
        process.env.QLEAVES_ADMIN_SEED_PASSWORD = previousSeedPassword;
      }
    }
  });

  it("blocks seeding in production when ALLOW_PRODUCTION_SEED is not true", async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    const previousAllowSeed = process.env.ALLOW_PRODUCTION_SEED;
    process.env.NODE_ENV = "production";
    delete process.env.ALLOW_PRODUCTION_SEED;

    try {
      await expect(seedDatabase()).rejects.toThrow("Production seeding is disabled by default");
    } finally {
      process.env.NODE_ENV = previousNodeEnv;
      if (previousAllowSeed === undefined) {
        delete process.env.ALLOW_PRODUCTION_SEED;
      } else {
        process.env.ALLOW_PRODUCTION_SEED = previousAllowSeed;
      }
    }
  });

  it("preserves product media and records when re-seeded", async () => {
    await seedDatabase();
    const housePlant = await attachOne(requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"slug\" IS NOT DISTINCT FROM $1 LIMIT 1",["house-plant"]),withMedia);
    await seedDatabase();
    const afterSeed = await attachOne(requireRow<ProductRow>("SELECT * FROM public.\"Product\" WHERE \"id\" IS NOT DISTINCT FROM $1 LIMIT 1",[housePlant.id]),withMedia);
    expect(afterSeed.media).toEqual(housePlant.media);
  });
});

