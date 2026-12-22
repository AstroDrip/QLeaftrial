import type { ProductRow } from "../../src/lib/db-rows.js";
import { fixtureWrite, fixtureWriteRow } from "../sql-fixtures.js";
import { closePool } from "../../src/lib/pg-pool.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { clearOrderRateLimit } from "../../src/modules/orders/order-rate-limit";
import { exportBackup, readBackup, restoreInto, writeBackup, migrateRestoreSchema, backupMigrations } from "../../scripts/backup";
import { loggedInAgent, resetDatabase, seededProduct, validOrder } from "../helpers";
import { PG_TEST_URL } from "./global-setup";

// Backup and restore drill on a real PostgreSQL: export the test database, restore it into a second empty
// database with the same migrations, and require every table to match exactly (rows and contents).
describe("backup and restore drill", () => {
  afterAll(() => closePool());

  it("restores every table exactly, Arabic text, dates, enums and JSON included", async () => {
    await fixtureWrite("DELETE FROM public.\"NotificationOutbox\"",[]);
    await resetDatabase();
    await clearOrderRateLimit();
    const product = await seededProduct("snake-plant");
    await fixtureWriteRow<ProductRow>("UPDATE public.\"Product\" SET \"nameAr\"=$1,\"humidity\"=$2,\"heightCm\"=$3,\"updatedAt\"=$4 WHERE \"id\" IS NOT DISTINCT FROM $5 RETURNING *",["نبتة الثعبان","Average",90,new Date(),product.id]);
    const order = await request(createApp()).post("/api/v1/orders").set("Idempotency-Key", `pg-${crypto.randomUUID()}`)
      .send(validOrder({ customerName: "مريم", items: [{ productId: product.id, quantity: 1 }] }));
    expect(order.status).toBe(201);
    await loggedInAgent();

    const backup = await exportBackup(PG_TEST_URL);
    expect(backup.tables.Order.rows).toBe(1);
    expect(backup.tables.qleaves_schema_migrations.rows).toBeGreaterThan(10);
    const directory = mkdtempSync(join(tmpdir(), "qleaves-backup-test-"));
    const file = join(directory, "backup.json.gz");
    writeBackup(file, backup);

    const admin = new pg.Client({ connectionString: PG_TEST_URL });
    await admin.connect();
    await admin.query("drop database if exists qleaves_restore_test");
    await admin.query("create database qleaves_restore_test");
    // Reproduce a production UTC export restored on a machine using a different time zone.
    await admin.query("alter database qleaves_restore_test set timezone to 'Asia/Kolkata'");
    await admin.end();
    const target = PG_TEST_URL.replace(/\/[^/]+$/, "/qleaves_restore_test");
    try {
      await migrateRestoreSchema(target, backupMigrations(backup));
      const zoneCheck = new pg.Client({ connectionString: target });
      await zoneCheck.connect();
      try {
        expect((await zoneCheck.query("select current_setting('TimeZone') as zone")).rows[0].zone).toBe("Asia/Kolkata");
      } finally { await zoneCheck.end(); }
      const result = await restoreInto(target, readBackup(file));
      expect(result.problems).toEqual([]);
      expect(result.ok).toBe(true);
      // An already-current restored historical ledger must remain exactly unchanged.
      await migrateRestoreSchema(target, backupMigrations(backup));
      expect((await exportBackup(target)).tables.qleaves_schema_migrations.fingerprint).toBe(backup.tables.qleaves_schema_migrations.fingerprint);

      const check = new pg.Client({ connectionString: target });
      await check.connect();
      const restored = await check.query(`select "customerName" from "Order"`);
      const plant = await check.query(`select "nameAr", "heightCm" from "Product" where id = $1`, [product.id]);
      await check.end();
      expect(restored.rows[0].customerName).toBe("مريم");
      expect(plant.rows[0]).toEqual({ nameAr: "نبتة الثعبان", heightCm: 90 });

      // A genuine change to migration metadata must still fail and roll the entire restore back.
      const altered = readBackup(file);
      const firstMigration = altered.tables.qleaves_schema_migrations.data[0] as { logs: string | null };
      firstMigration.logs = "tampered metadata for regression test";
      const refused = await restoreInto(target, altered);
      expect(refused).toEqual({ ok: false, problems: ["qleaves_schema_migrations: contents differ from the backup"], rows: 0 });
      const after = await exportBackup(target);
      for (const [table, content] of Object.entries(backup.tables)) {
        expect(after.tables[table].rows).toBe(content.rows);
        expect(after.tables[table].fingerprint).toBe(content.fingerprint);
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
