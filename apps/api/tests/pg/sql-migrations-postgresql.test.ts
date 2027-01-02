import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { relative } from "node:path";
import pg from "pg";
import { describe, expect, it } from "vitest";
import { PG_TEST_CONTEXT_FILE, PG_TEST_PORT } from "./global-setup.js";
import { appliedPrefix, applyDisposableMigrations, readMigrationHistory, readSqlMigrations, MIGRATION_ROOT } from "../../scripts/sql-migrations.js";
import { readSchemaManifest, schemaDifferences } from "../../scripts/pg-schema-manifest.js";
import { assertLocalUpgrade, assertReviewInvitationSecurity, exportBackup } from "../../scripts/backup.js";

const context = JSON.parse(readFileSync(PG_TEST_CONTEXT_FILE, "utf8")) as { dataDirectory: string; url: string };
const dataDirectory = context.dataDirectory;
const pgTestUrl = context.url;


async function temporaryDatabase<T>(operation: (client: pg.Client, url: string, database: string) => Promise<T>): Promise<T> {
  const database = `qleaves_parity_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Client({ connectionString: pgTestUrl, ssl: false, connectionTimeoutMillis: 5000 });
  await admin.connect();
  let created = false;
  try {
    const actual = await admin.query<{ data_dir: string }>("SELECT current_setting('data_directory') AS data_dir");
    if (!actual.rows[0] || relative(realpathSync(actual.rows[0].data_dir), realpathSync(dataDirectory)) !== "") throw new Error("Unexpected disposable test cluster");
    await admin.query(`CREATE DATABASE "${database}"`);
    created = true;
    const url = pgTestUrl.replace(/\/[^/]+$/, `/${database}`);
    const client = new pg.Client({ connectionString: url, ssl: false, connectionTimeoutMillis: 5000 });
    try { await client.connect(); return await operation(client, url, database); }
    finally { await client.end(); }
  } finally {
    try { if (created) await admin.query(`DROP DATABASE "${database}"`); }
    finally { await admin.end(); }
  }
}

describe("SQL migration engine on disposable PostgreSQL", () => {
  it("preserves products and media while retiring only the requested fields and space table", async () => {
    await temporaryDatabase(async (client, url, database) => {
      const identity = { dataDirectory, port: PG_TEST_PORT, database };
      await applyDisposableMigrations(client, identity, 21);
      await client.query(`INSERT INTO "Product" (id,slug,sku,name,"nameAr",description,"descriptionAr",category,"priceQar","costPrice","compareAtPriceQar","potIncluded",placement,published,"updatedAt") VALUES ('plant','plant','SKU','Plant','نبات','Original','وصف','Indoor',0,27,75,true,'indoor',false,now())`);
      await client.query(`INSERT INTO "ProductMedia" (id,"productId",url,"altText","sortOrder","updatedAt") VALUES ('photo','plant','/photo.webp','Plant',0,now())`);
      await client.query(`INSERT INTO "ProductSpace" ("productId",space) VALUES ('plant','desk')`);
      const before = await exportBackup(url);
      await applyDisposableMigrations(client, identity);
      const after = await exportBackup(url);
      expect(() => assertLocalUpgrade(before, after)).not.toThrow();
      expect(after.tables.ReviewInvitation.rows).toBe(0);
      await expect(assertReviewInvitationSecurity(client)).resolves.toBeUndefined();
      expect(after.tables.Product.rows).toBe(1);
      expect(after.tables.ProductMedia.rows).toBe(1);
      expect(after.tables.Product.data[0]).toMatchObject({ id: 'plant', sku: 'SKU', priceQar: 0, published: false, nameAr: 'نبات', descriptionAr: 'وصف' });
      expect(after.tables.Product.data[0]).not.toHaveProperty('costPrice');
      expect(after.tables.ProductSpace).toBeUndefined();
      expect(before.tables.ProductSpace.rows).toBe(1);
      expect(before.tables.Product.data[0]).toMatchObject({ costPrice: 27, compareAtPriceQar: 75, potIncluded: true, placement: 'indoor' });
    });
  }, 180_000);
  it("matches independent raw historical SQL replay, including the ledger schema", async () => {
    await temporaryDatabase(async (legacy, url) => {
      // Execute original files verbatim, not the runner's transformed SQL. P01 separately verified ORM parity.
      for(const migration of readSqlMigrations()) await legacy.query(readFileSync(join(MIGRATION_ROOT,migration.name,'migration.sql'),'utf8'));
      await legacy.query(`CREATE TABLE public."qleaves_schema_migrations" (id varchar(36) PRIMARY KEY NOT NULL,checksum varchar(64) NOT NULL,finished_at timestamptz,migration_name varchar(255) NOT NULL,logs text,rolled_back_at timestamptz,started_at timestamptz NOT NULL DEFAULT now(),applied_steps_count integer NOT NULL DEFAULT 0)`);
      const fresh = new pg.Client({ connectionString: pgTestUrl, ssl: false, connectionTimeoutMillis: 5000 });
      await fresh.connect();
      try {
        expect(schemaDifferences(await readSchemaManifest(legacy), await readSchemaManifest(fresh))).toEqual([]);
        const history = await readMigrationHistory(fresh);
        expect(appliedPrefix(readSqlMigrations(), history!)).toBe(31);
      } finally { await fresh.end(); }
    });
  }, 180_000);

  it("applies a historical prefix, resumes, and performs no writes on a second full run", async () => {
    await temporaryDatabase(async (client, _url, database) => {
      const identity = { dataDirectory, port: PG_TEST_PORT, database };
      expect(await applyDisposableMigrations(client, identity, 18)).toEqual({ applied: 18, total: 18 });
      expect(await applyDisposableMigrations(client, identity)).toEqual({ applied: 13, total: 31 });
      const history = await client.query('SELECT * FROM public."qleaves_schema_migrations" ORDER BY migration_name');
      expect(await applyDisposableMigrations(client, identity)).toEqual({ applied: 0, total: 31 });
      expect((await client.query('SELECT * FROM public."qleaves_schema_migrations" ORDER BY migration_name')).rows).toEqual(history.rows);
      await expect(applyDisposableMigrations(client, { ...identity, database: "qleaves_wrong" })).rejects.toThrow(/Wrong disposable/);
    });
  });

  it("refuses concurrent migration attempts and refuses to initialize an occupied schema", async () => {
    await temporaryDatabase(async (client, url, database) => {
      const identity = { dataDirectory, port: PG_TEST_PORT, database };
      const locker = new pg.Client({ connectionString: url, ssl: false });
      await locker.connect();
      try {
        await locker.query("SELECT pg_advisory_lock(20812,81210)");
        await expect(applyDisposableMigrations(client, identity)).rejects.toThrow(/runner is active/);
        expect(await readMigrationHistory(client)).toBeNull();
      } finally { await locker.end(); }
      await client.query('CREATE TABLE public."UnexpectedTable" (id integer)');
      await expect(applyDisposableMigrations(client, identity)).rejects.toThrow(/nonempty/);
      expect(await readMigrationHistory(client)).toBeNull();
    });
  });

  it("rolls back a failed historical migration and does not append its ledger record", async () => {
    await temporaryDatabase(async (client, _url, database) => {
      const identity = { dataDirectory, port: PG_TEST_PORT, database };
      await applyDisposableMigrations(client, identity, 19);
      // The historical 9j migration first adds the column and then creates this index. A pre-existing
      // index with that name forces the second statement to fail, proving the first is rolled back.
      await client.query('CREATE INDEX "Order_status_archivedAt_createdAt_idx" ON public."Order" ("createdAt")');
      const before = await readSchemaManifest(client);
      await expect(applyDisposableMigrations(client, identity, 20)).rejects.toThrow();
      expect(schemaDifferences(before, await readSchemaManifest(client))).toEqual([]);
      expect(appliedPrefix(readSqlMigrations(), (await readMigrationHistory(client))!)).toBe(19);
    });
  });
});
