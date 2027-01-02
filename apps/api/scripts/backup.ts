// QLeaves database backup and restore drill (stage 9). Free, no PostgreSQL tools needed.
//
//   npx tsx scripts/backup.ts export <file.json.gz>   read-only: one consistent snapshot of every table
//   npx tsx scripts/backup.ts drill  <file.json.gz>   restores the file into a throwaway local PostgreSQL (with all
//                                                      matching migrations) and checks every table against the backup
//
// Environment for export (direct connection, port 5432, never typed on the command line): BACKUP_DATABASE_URL.
// The backup holds customer details (names, phones, addresses): keep the file somewhere private.
//
// PostgreSQL itself turns each table into JSON (jsonb_agg) and back (jsonb_populate_recordset), so dates, numbers,
// enums and JSON columns come back exactly. Each table also gets a fingerprint (md5 over all its rows); the drill
// passes only when every restored table has the same number of rows and the same fingerprint.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import pg from "pg";
import { databaseConnection } from "../src/lib/database-connection.js";
import { applyDisposableMigrations, readSqlMigrations } from "./sql-migrations.js";

export type Backup = {
  format: "qleaves-backup-1";
  createdAt: string;
  source: string;
  tables: Record<string, { rows: number; fingerprint: string; data: unknown[] }>;
};

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

export async function tableNames(db: pg.Client): Promise<string[]> {
  const result = await db.query("select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name");
  return result.rows.map((row) => row.table_name as string);
}

/** Rows and an order-independent fingerprint of one table's full contents. */
export async function describeTable(db: pg.Client, table: string): Promise<{ rows: number; fingerprint: string }> {
  const result = await db.query(`select count(*)::int as rows, md5(coalesce(string_agg(t::text, '|' order by t::text), '')) as fingerprint from ${quote(table)} t`);
  return { rows: result.rows[0].rows as number, fingerprint: result.rows[0].fingerprint as string };
}

/** Reads every table in one read-only snapshot, so the backup is consistent even while orders arrive. */
export async function exportBackup(url: string): Promise<Backup> {
  const db = new pg.Client({ ...databaseConnection(url), connectionTimeoutMillis: 15_000, statement_timeout: 300_000 });
  await db.connect();
  try {
    await db.query("begin transaction isolation level repeatable read read only");
    // Composite-row text includes the session time zone for timestamptz values (notably migration ledger).
    // New snapshots use UTC regardless of the database server's or operator's local time zone.
    await db.query("set local time zone 'UTC'");
    const tables: Backup["tables"] = {};
    for (const table of await tableNames(db)) {
      const data = (await db.query(`select coalesce(jsonb_agg(t), '[]'::jsonb) as data from ${quote(table)} t`)).rows[0].data as unknown[];
      tables[table] = { ...(await describeTable(db, table)), data };
    }
    await db.query("commit");
    let source = "?";
    try { source = new URL(url).hostname; } catch { /* keep "?" */ }
    return { format: "qleaves-backup-1", createdAt: new Date().toISOString(), source, tables };
  } finally {
    await db.end();
  }
}

const apiRoot = fileURLToPath(new URL("..", import.meta.url));
const schemaRoot = join(apiRoot, "database", "postgresql");
const migrationRoot = join(schemaRoot, "migrations");

export function repositoryMigrations(): string[] {
  return readdirSync(migrationRoot, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
}

/** Accept only a completed, checksum-matching prefix of the repository migration history. */
export function backupMigrations(backup: Backup): string[] {
  const history = backup.tables.qleaves_schema_migrations?.data;
  if (!Array.isArray(history) || !history.length) throw new Error("Backup has no migration history");
  const completed = new Map<string, string>();
  for (const value of history) {
    const row = value as { migration_name?: string; checksum?: string; finished_at?: string | null; rolled_back_at?: string | null };
    if (row.rolled_back_at) continue;
    if (!row.finished_at || typeof row.migration_name !== "string" || typeof row.checksum !== "string" || completed.has(row.migration_name)) {
      throw new Error("Backup has incomplete or ambiguous migration history");
    }
    completed.set(row.migration_name, row.checksum);
  }
  const names = repositoryMigrations();
  const prefix = names.slice(0, completed.size);
  if (!prefix.length || prefix.length !== completed.size || prefix.some(name => !completed.has(name))) throw new Error("Backup migrations are not a known repository prefix");
  for (const name of prefix) {
    const sql = readFileSync(join(migrationRoot, name, "migration.sql"), "utf8");
    const lf = sql.replace(/\r\n/g, "\n");
    const checksums = [sql, lf, lf.replace(/\n/g, "\r\n")].map(text => createHash("sha256").update(text).digest("hex"));
    if (!checksums.includes(completed.get(name)!)) throw new Error(`Migration checksum differs: ${name}`);
  }
  return prefix;
}

function validateRestoreUrl(url: string): void {
  const target = new URL(url);
  if (target.hostname !== "127.0.0.1" || !/^\/qleaves_(?:restore|recovery|recovery_restore)(?:_test)?$/.test(target.pathname) || target.search || target.hash) throw new Error("Disposable local restore database required");
}

async function verifyRestoreCluster(db: pg.Client, expectedDataDir?: string): Promise<string> {
  const { rows } = await db.query<{ data_dir: string }>("select current_setting('data_directory') as data_dir");
  if (rows.length !== 1) throw new Error("Cannot identify restore cluster");
  const data = realpathSync(rows[0].data_dir);
  if (expectedDataDir !== undefined) {
    if (relative(realpathSync(expectedDataDir), data) !== "") throw new Error("Restore server is not the requested local cluster");
    return data;
  }
  const parent = dirname(data);
  if (basename(data) !== "data" || relative(realpathSync(tmpdir()), dirname(parent)) !== "" || !/^qleaves-(?:restore-drill|pg-test)-/.test(basename(parent))) {
    throw new Error("Restore database is not in a QLeaves disposable cluster");
  }
  return data;
}

/** Apply only an exact historical prefix on a verified disposable or private recovery cluster. */
export async function migrateRestoreSchema(url: string, migrations: string[], expectedDataDir?: string): Promise<void> {
  validateRestoreUrl(url);
  const names = readSqlMigrations().map(m => m.name);
  if (!migrations.length || migrations.length > names.length || migrations.some((name, index) => name !== names[index])) throw new Error("Invalid migration prefix");
  const target = new URL(url);
  if (!["postgresql:", "postgres:"].includes(target.protocol) || !target.port) throw new Error("Explicit local PostgreSQL port required");
  const db = new pg.Client({ connectionString: url, ssl: false, connectionTimeoutMillis: 5000 });
  try {
    await db.connect();
    const dataDirectory = await verifyRestoreCluster(db, expectedDataDir);
    // Identity is checked on the very connection that applies the SQL, not an earlier connection.
    await applyDisposableMigrations(db, { database: target.pathname.slice(1), port: Number(target.port), dataDirectory }, migrations.length);
  } finally { await db.end(); }
}

/** Loads a backup into an empty database that already has the schema, then compares every table. */
export async function restoreInto(url: string, backup: Backup, expectedDataDir?: string): Promise<{ ok: boolean; problems: string[]; rows: number }> {
  validateRestoreUrl(url);
  const db = new pg.Client({ connectionString: url, ssl: false, connectionTimeoutMillis: 5000 });
  await db.connect();
  const problems: string[] = [];
  try {
    await verifyRestoreCluster(db, expectedDataDir);
    await db.query("begin");
    const existing = await tableNames(db);
    for (const table of Object.keys(backup.tables)) if (!existing.includes(table)) problems.push(`${table}: missing in the restored schema`);
    for (const table of existing) if (!Object.hasOwn(backup.tables, table)) problems.push(`${table}: missing in the backup`);
    if (problems.length) {
      await db.query("rollback");
      return { ok: false, problems, rows: 0 };
    }
    // Foreign keys are checked by the source database already; switching them off here lets tables load in any order.
    await db.query("set local session_replication_role = replica");
    for (const [table, content] of Object.entries(backup.tables)) {
      await db.query(`delete from ${quote(table)}`);
      for (let start = 0; start < content.data.length; start += 500) {
        await db.query(`insert into ${quote(table)} select * from jsonb_populate_recordset(null::${quote(table)}, $1::jsonb)`, [JSON.stringify(content.data.slice(start, start + 500))]);
      }
    }
    const compare = async () => {
      const differences: string[] = [];
      let rows = 0;
      for (const [table, content] of Object.entries(backup.tables)) {
        const restored = await describeTable(db, table);
        rows += restored.rows;
        if (restored.rows !== content.rows) differences.push(`${table}: ${restored.rows} rows restored, ${content.rows} in the backup`);
        else if (restored.fingerprint !== content.fingerprint) differences.push(`${table}: contents differ from the backup`);
      }
      return { rows, problems: differences };
    };
    // Try the local default first for compatibility with older locally created snapshots. UTC also
    // verifies snapshots made on a UTC server and the normalized exports above. Never ignore a table
    // or substitute a newly computed fingerprint for the original backup's fingerprint.
    let result = await compare();
    if (result.problems.length) {
      await db.query("set local time zone 'UTC'");
      result = await compare();
    }
    await db.query(result.problems.length ? "rollback" : "commit");
    return { ok: result.problems.length === 0, problems: result.problems, rows: result.problems.length ? 0 : result.rows };
  } catch (error) {
    await db.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    await db.end();
  }
}

export const writeBackup = (file: string, backup: Backup) => writeFileSync(file, gzipSync(JSON.stringify(backup)));
export function readBackup(file: string): Backup {
  const backup = JSON.parse(gunzipSync(readFileSync(file)).toString("utf8")) as Backup;
  if (backup.format !== "qleaves-backup-1") throw new Error("This is not a QLeaves backup file.");
  return backup;
}

/** Restore drill: a throwaway PostgreSQL on this computer, the repository's migrations, the backup, the checks. */
async function drill(file: string): Promise<void> {
  const backup = readBackup(file);
  const { default: EmbeddedPostgres } = await import("embedded-postgres");
  const directory = mkdtempSync(join(tmpdir(), "qleaves-restore-drill-"));
  const port = 54339;
  const url = `postgresql://postgres:postgres@127.0.0.1:${port}/qleaves_restore`;
  const server = new EmbeddedPostgres({ databaseDir: join(directory, "data"), user: "postgres", password: "postgres", port, persistent: false, initdbFlags: ["--encoding=UTF8", "--locale=C"], onLog: () => undefined });
  try {
    await server.initialise();
    await server.start();
    const admin = new pg.Client({ connectionString: url.replace(/\/[^/]+$/, "/postgres"), ssl: false, connectionTimeoutMillis: 5000 });
    try {
      await admin.connect();
      const { rows } = await admin.query<{ data_dir: string }>("select current_setting('data_directory') as data_dir");
      if (rows.length !== 1 || relative(realpathSync(join(directory, "data")), realpathSync(rows[0].data_dir)) !== "") throw new Error("Restore server is not the new temporary cluster");
      await admin.query("create database qleaves_restore");
    } finally {
      await admin.end();
    }
    await migrateRestoreSchema(url, backupMigrations(backup));
    const result = await restoreInto(url, backup);
    console.log(`Backup of ${backup.source} taken ${backup.createdAt}: ${Object.keys(backup.tables).length} tables, ${result.rows} rows restored.`);
    for (const [table, content] of Object.entries(backup.tables)) console.log(`  ${table}: ${content.rows}`);
    if (result.ok) console.log("RESULT: SUCCESS - every table was restored and matches the backup exactly.");
    else { console.log(`RESULT: PROBLEMS\n  ${result.problems.join("\n  ")}`); process.exitCode = 3; }
  } finally {
    await server.stop().catch(() => undefined);
    rmSync(directory, { recursive: true, force: true });
  }
}

const inventoryRemoval = "9i_remove_reseller_inventory";
export const archiveMigration = "9j_archive_delivered_orders";
export const framingMigration = "9k_catalogue_photo_framing";
export const productCleanupMigration = "9l_remove_obsolete_product_fields";
const reviewInvitationMigration = "9m_review_invitations";
const reviewInvitationSecurityMigration = "9n_review_invitation_security";
const priceConfirmationMigration = "9o_outdoor_price_confirmation";
const careTemplateMigration = "9p_care_templates";
const optionalOrderEmailMigration = "9q_optional_order_email";
const orderLevelReviewsMigration = "9r_order_level_reviews";
const outdoorPriceSurchargesMigration = "9s_outdoor_price_surcharges";
const greenSpacesMigration = "9t_green_spaces_projects";
const storyConsentMigration = "9u_manual_customer_story_consent";

const reviewedUpgrades = new Set([
  inventoryRemoval,
  archiveMigration,
  framingMigration,
  productCleanupMigration,
  reviewInvitationMigration,
  reviewInvitationSecurityMigration,
  priceConfirmationMigration,
  careTemplateMigration,
  optionalOrderEmailMigration,
  orderLevelReviewsMigration,
  outdoorPriceSurchargesMigration,
  greenSpacesMigration,
  storyConsentMigration
]);

/** No other schema changes are authorized by this local-copy operation. */
export function localCopyMigrations(backup: Backup): string[] {
  const prefix = backupMigrations(backup);
  const pending = repositoryMigrations().slice(prefix.length);
  if (pending.some(name => !reviewedUpgrades.has(name))) {
    throw new Error("Local copy requires separate review of pending migrations");
  }
  return pending;
}

const canonical = (value: unknown): string => JSON.stringify(value, (_key, item: unknown) => {
  if (!item || typeof item !== "object" || Array.isArray(item)) return item;
  return Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
});
const sortedRows = (rows: unknown[]) => rows.map(canonical).sort();

/** Compare every retained record, allowing only reviewed 9i/9j/9k transformations and new migration history. */
export function assertLocalUpgrade(before: Backup, after: Backup): void {
  const previous = backupMigrations(before);
  const next = backupMigrations(after);
  const pending = localCopyMigrations(before);
  const applied = next.slice(previous.length);
  if (!applied.length || canonical(pending.slice(0, applied.length)) !== canonical(applied)) throw new Error("Unexpected migration history after local upgrade");
  const removed = new Set(applied.includes(inventoryRemoval) ? ["Inventory", "InventoryMovement"] : []);
  if (applied.includes(productCleanupMigration)) removed.add("ProductSpace");
  for (const table of removed) if (Object.hasOwn(after.tables, table)) throw new Error(`${table}: obsolete table still exists`);
  const created = new Set(
  [
    ...(applied.includes(reviewInvitationMigration) ? ["ReviewInvitation"] : []),
    ...(applied.includes(careTemplateMigration) ? ["CareTemplate"] : []),
    ...(applied.includes(orderLevelReviewsMigration) ? ["ReviewProduct", "OrderReviewInvitation"] : [])
  ]
);
const expectedTables = [
  ...Object.keys(before.tables).filter(table => !removed.has(table)),
  ...created
].sort();
  if (canonical(expectedTables) !== canonical(Object.keys(after.tables).sort())) throw new Error("Unexpected table set after local migration");
  for (const table of expectedTables) {
    const old = before.tables[table];
    const current = after.tables[table];
    if (created.has(table)) {
  if (current.rows !== 0 || current.data.length !== 0) {
    throw new Error(`${table}: expected an empty newly created table`);
  }
  continue;
}
    let expected = old.data;
    if (table === "Review" && (applied.includes(reviewInvitationMigration) || applied.includes(orderLevelReviewsMigration))) {
  expected = old.data.map(value => ({
    ...(value as Record<string, unknown>),
    ...(applied.includes(reviewInvitationMigration) ? { orderItemId: null } : {}),
    ...(applied.includes(orderLevelReviewsMigration) ? { orderId: null } : {})
  }));
}
    if (table === "Review" && applied.includes(storyConsentMigration)) {
      // Consent is never inferred for existing stories: both new columns must stay empty.
      expected = expected.map(value => ({ ...(value as Record<string, unknown>), publicationConsentAt: null, publicationConsentBy: null }));
    }
    if (table === "Product" && applied.includes(productCleanupMigration)) {
      expected = old.data.map(value => {
        const row = { ...(value as Record<string, unknown>) };
        delete row.costPrice;
        delete row.compareAtPriceQar;
        delete row.potIncluded;
        delete row.placement;
        return row;
      });
    }
    if (table === "Order" || table === "OrderItem") {
      expected = old.data.map(value => {
        const row = { ...(value as Record<string, unknown>) };
        if (applied.includes(inventoryRemoval) && table === "Order" && (row.status === "PREPARING" || row.status === "OUT_FOR_DELIVERY")) row.status = "CONFIRMED";
        if (applied.includes(inventoryRemoval) && table === "OrderItem") { delete row.reservedQuantity; delete row.fulfilledQuantity; }
        if (applied.includes(archiveMigration) && table === "Order") row.archivedAt = null;
        if (applied.includes(priceConfirmationMigration)) Object.assign(row, table === "Order"
          ? { priceConfirmationPending: false }
          : { priceToConfirm: false, priceConfirmedAt: null, priceConfirmedBy: null });
        if (applied.includes(outdoorPriceSurchargesMigration) && table === "OrderItem") row.priceSurchargeQar = 0;
        return row;
      });
    }
    if (table === "BlogArticle" && applied.includes(greenSpacesMigration)) {
      expected = old.data.map(value => ({ ...(value as Record<string, unknown>), kind: "story", featured: false, project: null }));
    }
    if (table === "ProductMedia" && applied.includes(framingMigration)) {
      expected = old.data.map(value => ({ ...(value as Record<string, unknown>), catalogueCrop: null }));
    }
    let actual = current.data;
    if (table === "qleaves_schema_migrations") {
      const existing = new Set(old.data.map(value => (value as { id: string }).id));
      const added = current.data.filter(value => !existing.has((value as { id: string }).id));
      if (canonical(added.map(value => (value as { migration_name: string }).migration_name).sort()) !== canonical([...applied].sort())) throw new Error("Unexpected new migration records");
      actual = current.data.filter(value => existing.has((value as { id: string }).id));
    }
    if (expected.length !== actual.length || canonical(sortedRows(expected)) !== canonical(sortedRows(actual))) throw new Error(`${table}: unexpected changes during local migration`);
  }
}

export async function assertReviewInvitationSecurity(
  client: pg.Client,
  table: "ReviewInvitation" | "CareTemplate" | "OrderReviewInvitation" | "ReviewProduct" = "ReviewInvitation"
): Promise<void> {
  const { rows } = await client.query<{
    role_name: string;
    rls: boolean;
    forced: boolean;
    table_access: boolean;
    column_access: boolean;
  }>(`
    SELECT
      r.rolname AS role_name,
      c.relrowsecurity AS rls,
      c.relforcerowsecurity AS forced,
      has_table_privilege(
        r.oid, c.oid,
        'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'
      ) AS table_access,
      has_any_column_privilege(
        r.oid, c.oid,
        'SELECT,INSERT,UPDATE,REFERENCES'
      ) AS column_access
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN pg_roles r
    WHERE n.nspname = 'public'
      AND c.relname = $1
      AND c.relkind IN ('r', 'p')
      AND r.rolname IN ('anon', 'authenticated')
    ORDER BY r.rolname
  `, [table]);

  if (
    rows.length !== 2 ||
    ["anon", "authenticated"].some(role => {
      const row = rows.find(item => item.role_name === role);
      return !row ||
        !row.rls ||
        row.forced ||
        row.table_access ||
        row.column_access;
    })
  ) {
    throw new Error(`${table} security verification failed`);
  }
}

const localPort = 54349;
const localRoot = () => join(homedir(), "QLeaves-Private-Backups");
const localUrl = (password: string) => `postgresql://postgres:${password}@127.0.0.1:${localPort}/qleaves_restore`;

/** A persistent, stopped copy on disk. Never accepts a production connection URL. */
async function localCopy(file: string): Promise<void> {
  const backup = readBackup(file);
  const prefix = backupMigrations(backup);
  const pending = localCopyMigrations(backup);
  const { default: EmbeddedPostgres } = await import("embedded-postgres");
  mkdirSync(localRoot(), { recursive: true });
  const root = realpathSync(localRoot());
  // Do not accidentally put real production records in the Git worktree via a junction or symlink.
  const repo = realpathSync(join(apiRoot, "..", ".."));
  const inside = relative(repo, root);
  if (!inside || (!isAbsolute(inside) && inside !== ".." && !inside.startsWith(`..${sep}`))) throw new Error("Private copy directory must be outside the repository");
  const directory = mkdtempSync(join(root, "qleaves-local-"));
  const dataDir = join(directory, "data");
  const password = randomBytes(24).toString("hex");
  const url = localUrl(password);
  const server = new EmbeddedPostgres({ databaseDir: dataDir, user: "postgres", password, port: localPort, persistent: true, initdbFlags: ["--encoding=UTF8", "--locale=C"], onLog: () => undefined });
  let ready = false;
  try {
    await server.initialise();
    // Private copied production records must not be exposed to the LAN or to unauthenticated local clients.
    writeFileSync(join(dataDir, "postgresql.auto.conf"), "listen_addresses = '127.0.0.1'\n");
    writeFileSync(join(dataDir, "pg_hba.conf"), "host all all 127.0.0.1/32 scram-sha-256\n");
    await server.start();
    const admin = new pg.Client({ connectionString: url.replace(/\/[^/]+$/, "/postgres"), ssl: false, connectionTimeoutMillis: 5000 });
    try {
      await admin.connect();
      await verifyRestoreCluster(admin, dataDir);
      await admin.query("create database qleaves_restore");
    } finally { await admin.end(); }
    await migrateRestoreSchema(url, prefix, dataDir);
    const result = await restoreInto(url, backup, dataDir);
    if (!result.ok) throw new Error(`Local copy restore failed: ${result.problems.join("; ")}`);
    // Re-export in canonical UTC before applying the migration, for legacy backups with other timestamp formatting.
    const before = await exportBackup(url);
    if (pending.length) {
      await migrateRestoreSchema(url, repositoryMigrations(), dataDir);
      assertLocalUpgrade(before, await exportBackup(url));

      if (pending.includes(reviewInvitationSecurityMigration)) {
        const securityClient = new pg.Client({
          connectionString: url,
          ssl: false,
          connectionTimeoutMillis: 5000
        });
        try {
          await securityClient.connect();
          await verifyRestoreCluster(securityClient, dataDir);
          await assertReviewInvitationSecurity(securityClient);
          if (pending.includes(careTemplateMigration)) await assertReviewInvitationSecurity(securityClient, "CareTemplate");
          if (pending.includes(orderLevelReviewsMigration)) {
            await assertReviewInvitationSecurity(securityClient, "OrderReviewInvitation");
            await assertReviewInvitationSecurity(securityClient, "ReviewProduct");
          }
        } finally {
          await securityClient.end();
        }
      }
    }
    await server.stop();
    writeFileSync(join(directory, "local-copy.json"), JSON.stringify({ format: "qleaves-local-copy-1", password, port: localPort }, null, 2), { mode: 0o600, flag: "wx" });
    ready = true;
    console.log(`RESULT: SUCCESS - ${result.rows} original rows verified; ${pending.length} local migration(s); persistent database stopped.`);
    console.log(`Local copy: ${directory}`);
  } finally {
    if (!ready) {
      await server.stop().catch(() => undefined);
      console.error(`Incomplete local copy retained for inspection (do not start): ${directory}`);
    }
  }
}

/** Starts the private cluster; optionally serves the isolated preview. Ctrl+C stops both. */
async function localStart(directory: string, preview = false): Promise<void> {
  const root = realpathSync(localRoot());
  const path = realpathSync(directory);
  if (relative(root, dirname(path)) !== "" || !basename(path).startsWith("qleaves-local-")) throw new Error("Expected a private QLeaves local-copy directory");
  const marker = JSON.parse(readFileSync(join(path, "local-copy.json"), "utf8")) as { format?: string; password?: string; port?: number };
  if (marker.format !== "qleaves-local-copy-1" || marker.port !== localPort || !/^[a-f0-9]{48}$/.test(marker.password ?? "")) throw new Error("Invalid local copy marker");
  const dataDir = realpathSync(join(path, "data"));
  if (relative(path, dirname(dataDir)) !== "" || basename(dataDir) !== "data") throw new Error("Invalid local data directory");
  const { default: EmbeddedPostgres } = await import("embedded-postgres");
  const server = new EmbeddedPostgres({ databaseDir: dataDir, user: "postgres", password: marker.password!, port: localPort, persistent: true, onLog: () => undefined });
  let stop!: () => void;
  const stopped = new Promise<void>(resolve => { stop = resolve; });
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    await server.start();
    const db = new pg.Client({ connectionString: localUrl(marker.password!), ssl: false, connectionTimeoutMillis: 5000 });
    try { await db.connect(); await verifyRestoreCluster(db, dataDir); } finally { await db.end(); }
    console.log(`Local PostgreSQL ready on 127.0.0.1:${localPort}/qleaves_restore. Press Ctrl+C to stop.`);
    if (preview) {
      const { runLocalPreview } = await import("./local-preview.js");
      await runLocalPreview(localUrl(marker.password!), dataDir, stopped);
    } else {
      console.log("No application or external service has been started. Local connection password is in the private marker file.");
      await stopped;
    }
  } finally {
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
    await server.stop();
  }
}

async function main(): Promise<void> {
  const [mode, file] = process.argv.slice(2);
  if (!file || !["export", "drill", "local-copy", "local-start", "local-preview"].includes(mode)) throw new Error("Use: backup.ts export|drill|local-copy <file.json.gz> | local-start|local-preview <directory>");
  if (mode === "export") {
    const url = process.env.BACKUP_DATABASE_URL?.trim();
    if (!url) throw new Error("Set BACKUP_DATABASE_URL first.");
    const backup = await exportBackup(url);
    writeBackup(file, backup);
    const rows = Object.values(backup.tables).reduce((sum, table) => sum + table.rows, 0);
    console.log(`RESULT: SUCCESS - ${Object.keys(backup.tables).length} tables, ${rows} rows saved to ${file}`);
  } else if (mode === "local-copy") {
    await localCopy(file);
  } else if (mode === "local-start" || mode === "local-preview") {
    await localStart(file, mode === "local-preview");
  } else {
    await drill(file);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => { console.error(`RESULT: FAILED - ${error instanceof Error ? error.message : String(error)}`); process.exitCode = 1; });
}
