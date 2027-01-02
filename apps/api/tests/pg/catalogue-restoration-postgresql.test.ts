import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import pg from "pg";
import { PG_TEST_URL } from "./global-setup";
import { assertLocalUpgrade, localCopyMigrations, backupMigrations, exportBackup, migrateRestoreSchema, repositoryMigrations, restoreInto } from "../../scripts/backup";
import { inspectRelease } from "../../scripts/inspect-release";
import { buildExecutionSql } from "../../../../scripts/qleaves-recovery/recovery-sql.mjs";

const sql = readFileSync(new URL("../../../../scripts/qleaves-recovery/qleaves-production-restore.sql", import.meta.url), "utf8");
const manifest = JSON.parse(readFileSync(new URL("../../../../scripts/qleaves-recovery/restore-manifest.json", import.meta.url), "utf8"));
const historicalUrl = PG_TEST_URL.replace(/\/[^/]+$/, "/qleaves_recovery_test");
const restoreUrl = PG_TEST_URL.replace(/\/[^/]+$/, "/qleaves_recovery_restore_test");
const db = new pg.Client({ connectionString: historicalUrl });
const removal = "9i_remove_reseller_inventory";
const archive = "9j_archive_delivered_orders";
const framing = "9k_catalogue_photo_framing";
const cleanup = "9l_remove_obsolete_product_fields";
const reviews = "9m_review_invitations";
const reviewSecurity = "9n_review_invitation_security";
const priceConfirmation = "9o_outdoor_price_confirmation";
const careTemplates = "9p_care_templates";
const optionalOrderEmail = "9q_optional_order_email";
const orderLevelReviews = "9r_order_level_reviews";
const outdoorPriceSurcharges = "9s_outdoor_price_surcharges";
const greenSpaces = "9t_green_spaces_projects";
const storyConsent = "9u_manual_customer_story_consent";
// PostgreSQL timestamp-without-time-zone columns store UTC; pg otherwise interprets them
// in the Windows process timezone and changes the instant during JSON comparison.
pg.types.setTypeParser(1114, value => new Date(value.replace(' ', 'T') + 'Z'));
const quote = (s: string) => '"' + s.replaceAll('"', '""') + '"';
const stable = (value: unknown): unknown => value instanceof Date ? value.toISOString() : Array.isArray(value) ? value.map(stable) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k,v]) => [k,stable(v)])) : value;
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(stable(value))).digest("hex");

describe("catalogue recovery transaction", () => {
  beforeAll(async () => {
    const target = new URL(PG_TEST_URL);
    if (target.hostname !== "127.0.0.1" || target.pathname !== "/qleaves_test") throw new Error("Disposable test database required");
    const admin = new pg.Client({ connectionString: PG_TEST_URL });
    await admin.connect();
    try {
      await admin.query("create database qleaves_recovery_test");
    } finally { await admin.end(); }
    const migrations = repositoryMigrations();
    const index = migrations.indexOf(removal);
    if (index < 1) throw new Error("Historical migration boundary missing");
    await migrateRestoreSchema(historicalUrl, migrations.slice(0, index));
    await db.connect();
    await db.query('TRUNCATE public."Product" CASCADE');
    await db.query('DELETE FROM public."Category"');
    for (const c of [...manifest.categories].sort((a, b) => Number(Boolean(a.parentId)) - Number(Boolean(b.parentId)))) {
      await db.query('INSERT INTO public."Category" (id,slug,name,"parentId","updatedAt") VALUES ($1,$2,$3,$4,now())', [c.id,c.slug,c.name,c.parentId]);
    }
  });
  afterAll(() => db.end());

  it("aborts on a conflicting category before inserting any product", async () => {
    await db.query('UPDATE public."Category" SET name=$1 WHERE slug=$2', ['Incorrect root', 'indoor']);
    await expect(db.query(sql)).rejects.toThrow(/Category mismatch/);
    await db.query('ROLLBACK');
    expect(Number((await db.query('SELECT count(*) FROM public."Product"')).rows[0].count)).toBe(0);
    await db.query('UPDATE public."Category" SET name=$1 WHERE slug=$2', ['Indoor Plants', 'indoor']);
  });

  it("restores all expected fields, media, zero inventory and private owner drafts atomically", async () => {
    expect(createHash('sha256').update(sql).digest('hex')).toBe(manifest.sqlSha256);
    expect(sql).not.toMatch(/\b(?:DELETE\s+FROM|TRUNCATE|DROP\s+(?:TABLE|TYPE)|ALTER\s+TABLE)\b/i);
    const protectedTables: Record<string, {fingerprint:string}> = {};
    for (const table of ['Category','AdminUser','Order','StoreSettings','qleaves_schema_migrations']) {
      protectedTables[table] = { fingerprint: (await db.query(`SELECT md5(coalesce(string_agg(t::text,'|' ORDER BY t::text),'')) AS hash FROM public.${quote(table)} t`)).rows[0].hash };
    }
    await db.query(buildExecutionSql(sql, protectedTables));
    for (const [table, expected] of Object.entries(manifest.fingerprints) as [string, {columns:string[];sha256:string}][]) {
      const order = table === 'Inventory' || table === 'ProductCategory' ? 'productId' : 'id';
      const rows = (await db.query(`SELECT ${expected.columns.map(quote).join(',')} FROM public.${quote(table)} ORDER BY ${quote(order)} COLLATE "C"`)).rows;
      expect(rows).toHaveLength(manifest.counts[table]);
      expect(digest(rows), table).toBe(expected.sha256);
    }
    expect(Number((await db.query('SELECT count(*) FROM public."Product" WHERE NOT published AND "needsReview" AND "priceQar"=0 AND "costPrice"=0')).rows[0].count)).toBe(69);
    expect(Number((await db.query('SELECT count(*) FROM public."ProductCategory" WHERE "ownerPriority"')).rows[0].count)).toBe(92);
  });

  it("refuses a repeated import and leaves the restored catalogue intact", async () => {
    await expect(db.query(sql)).rejects.toThrow(/not empty/);
    await db.query('ROLLBACK');
    expect(Number((await db.query('SELECT count(*) FROM public."Product"')).rows[0].count)).toBe(manifest.counts.Product);
    expect(Number((await db.query('SELECT count(*) FROM public."ProductMedia"')).rows[0].count)).toBe(278);
  });

  it("restores a pre-removal backup exactly and then migrates without changing catalogue contents", async () => {
    const inspection = await inspectRelease(db, "pre-inventory");
    expect(inspection.pending).toEqual([removal, archive, framing, cleanup, reviews, reviewSecurity, priceConfirmation, careTemplates, optionalOrderEmail, orderLevelReviews, outdoorPriceSurcharges, greenSpaces, storyConsent]);
    expect(inspection.counts.Product).toBe(manifest.counts.Product);
    await expect(inspectRelease(db, "post")).rejects.toThrow(/Unexpected pending migration/);
    const backup = await exportBackup(historicalUrl);
    const prefix = backupMigrations(backup);
    expect(prefix).not.toContain(removal);
    expect(localCopyMigrations(backup)).toEqual([removal, archive, framing, cleanup, reviews, reviewSecurity, priceConfirmation, careTemplates, optionalOrderEmail, orderLevelReviews, outdoorPriceSurcharges, greenSpaces, storyConsent]);
    expect(backup.tables.Inventory.rows).toBe(manifest.counts.Inventory);
    const admin = new pg.Client({ connectionString: PG_TEST_URL });
    await admin.connect();
    try {
      await admin.query("create database qleaves_recovery_restore_test");
      try {
        await migrateRestoreSchema(restoreUrl, prefix);
        expect((await restoreInto(restoreUrl, backup)).ok).toBe(true);
        const unknown = structuredClone(backup);
        const migration = unknown.tables.qleaves_schema_migrations.data[0] as { checksum: string };
        migration.checksum = "0".repeat(64);
        expect(() => backupMigrations(unknown)).toThrow(/Migration checksum differs/);
        // A corrupted backup must not commit even if every insert succeeded.
        const corrupt = structuredClone(backup);
        const first = corrupt.tables.Product.data[0] as { name: string };
        first.name += " (corrupted restore test)";
        const failed = await restoreInto(restoreUrl, corrupt);
        expect(failed.ok).toBe(false);
        expect(failed.problems).toContain("Product: contents differ from the backup");
        expect((await exportBackup(restoreUrl)).tables.Product.fingerprint).toBe(backup.tables.Product.fingerprint);
        await migrateRestoreSchema(restoreUrl, repositoryMigrations().slice(0, repositoryMigrations().indexOf(archive)));
        const beforeArchive = await exportBackup(restoreUrl);
        const intermediate = new pg.Client({ connectionString: restoreUrl });
        await intermediate.connect();
        try { expect((await inspectRelease(intermediate, "pre")).pending).toEqual([archive, framing, cleanup, reviews, reviewSecurity, priceConfirmation, careTemplates, optionalOrderEmail, orderLevelReviews, outdoorPriceSurcharges, greenSpaces, storyConsent]); }
        finally { await intermediate.end(); }
        // Include an actual historical paid delivered order in the additive migration rehearsal.
        const oldDb = new pg.Client({ connectionString: restoreUrl });
        await oldDb.connect();
        try {
          await oldDb.query(`insert into "Order" (id,"orderNumber","customerName",phone,email,"addressLine1",area,"paymentMethod","paymentStatus",status,"subtotalQar","updatedAt") values ('archive-fixture','ARCHIVE-FIXTURE','Fixture','+97455551234','fixture@example.invalid','Fixture','Doha','COD','PAID','DELIVERED',25,now())`);
        } finally { await oldDb.end(); }
        const paidBefore = await exportBackup(restoreUrl);
        await migrateRestoreSchema(restoreUrl, repositoryMigrations().slice(0, repositoryMigrations().indexOf(framing)));
        const beforeFraming = await exportBackup(restoreUrl);
        assertLocalUpgrade(paidBefore, beforeFraming);
        expect(localCopyMigrations(beforeFraming)).toEqual([framing, cleanup, reviews, reviewSecurity, priceConfirmation, careTemplates, optionalOrderEmail, orderLevelReviews, outdoorPriceSurcharges, greenSpaces, storyConsent]);
        const framingDb = new pg.Client({ connectionString: restoreUrl });
        await framingDb.connect();
        try { expect((await inspectRelease(framingDb, "pre-framing")).pending).toEqual([framing, cleanup, reviews, reviewSecurity, priceConfirmation, careTemplates, optionalOrderEmail, orderLevelReviews, outdoorPriceSurcharges, greenSpaces, storyConsent]); }
        finally { await framingDb.end(); }
        await migrateRestoreSchema(restoreUrl, repositoryMigrations().slice(0, repositoryMigrations().indexOf(cleanup)));
        const beforeCleanup = await exportBackup(restoreUrl);
        assertLocalUpgrade(beforeFraming, beforeCleanup);
        const cleanupBoundary = new pg.Client({ connectionString: restoreUrl });
        await cleanupBoundary.connect();
        try { expect((await inspectRelease(cleanupBoundary, "pre-cleanup")).pending).toEqual([cleanup, reviews, reviewSecurity, priceConfirmation, careTemplates, optionalOrderEmail, orderLevelReviews, outdoorPriceSurcharges, greenSpaces, storyConsent]); }
        finally { await cleanupBoundary.end(); }
        await migrateRestoreSchema(restoreUrl, repositoryMigrations());
        const paidAfter = await exportBackup(restoreUrl);
        assertLocalUpgrade(beforeCleanup, paidAfter);
        assertLocalUpgrade(paidBefore, paidAfter);
        assertLocalUpgrade(beforeFraming, paidAfter);
        expect(paidAfter.tables.Order.data).toContainEqual(expect.objectContaining({ id: "archive-fixture", archivedAt: null, paymentStatus: "PAID", status: "DELIVERED" }));
        // Remove only the synthetic fixture so the original historical comparison remains exact.
        const cleanupDb = new pg.Client({ connectionString: restoreUrl });
        await cleanupDb.connect();
        try { await cleanupDb.query(`delete from "Order" where id='archive-fixture'`); } finally { await cleanupDb.end(); }
        expect(localCopyMigrations(beforeArchive)).toEqual([archive, framing, cleanup, reviews, reviewSecurity, priceConfirmation, careTemplates, optionalOrderEmail, orderLevelReviews, outdoorPriceSurcharges, greenSpaces, storyConsent]);
        const postDb = new pg.Client({ connectionString: restoreUrl });
        await postDb.connect();
        try {
          expect((await inspectRelease(postDb, "post")).pending).toEqual([]);
          await expect(inspectRelease(postDb, "pre")).rejects.toThrow(/Unexpected pending migration/);
        } finally { await postDb.end(); }
        const migrated = await exportBackup(restoreUrl);
        assertLocalUpgrade(backup, migrated);
        expect(localCopyMigrations(migrated)).toEqual([]);
        const changed = structuredClone(migrated);
        (changed.tables.Product.data[0] as { name: string }).name += " changed";
        expect(() => assertLocalUpgrade(backup, changed)).toThrow(/Product: unexpected changes/);
        const changedCrop = structuredClone(migrated);
        (changedCrop.tables.ProductMedia.data[0] as { catalogueCrop: string | null }).catalogueCrop = "unexpected";
        expect(() => assertLocalUpgrade(backup, changedCrop)).toThrow(/ProductMedia: unexpected changes/);
        expect(migrated.tables.Inventory).toBeUndefined();
        expect(migrated.tables.InventoryMovement).toBeUndefined();
        for (const table of ["Product", "ProductMedia", "ProductCategory", "Category"]) {
          expect(migrated.tables[table].rows, table).toBe(backup.tables[table].rows);
          if (table === "ProductMedia") {
            // A new nullable column changes the full-row fingerprint, but no old value may change.
            expect(migrated.tables[table].data.every(row => (row as { catalogueCrop: unknown }).catalogueCrop === null)).toBe(true);
          } else if (table !== "Product") expect(migrated.tables[table].fingerprint, table).toBe(backup.tables[table].fingerprint);
        }
      } finally {
        await admin.query("drop database qleaves_recovery_restore_test");
      }
    } finally { await admin.end(); }
  });
});
