import { createHash, randomUUID } from "node:crypto";
import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { homedir, tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import type pg from "pg";

export const MIGRATION_ROOT = fileURLToPath(new URL("../database/postgresql/migrations/", import.meta.url));
export type SqlMigration = { name: string; checksum: string; accepted: readonly string[]; sql: string };
export type HistoryRow = { migration_name: string; checksum: string; finished_at: Date | string | null; rolled_back_at: Date | string | null };
export type DisposableIdentity = { database: string; dataDirectory: string; port: number };
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

// All known historical scripts pinned to normalized bytes. New migrations require explicit review of this register.
const historical: Readonly<Record<string, string>> = {
  "0_init": "553272c5e73027f19859fc6274338a79ba4312c56c494e212fbcde3ea508a200",
  "1_order_idempotency_key": "faf3a38999edb5649ec1486b3b4e19992980bf1522ea450896f3e0288afa01e0",
  "2_product_details": "43cc17abcb83895b02e97a8f6f2d8efbbf5699cd79c8cadbf4ca5046bcad0389",
  "3_search_aliases": "67d35d77ee81384ba708229c6be2a286962ef0f0d686e8b3b5070b61459afe73",
  "4_delivery_confirmation_sheet_sync": "1964b840753a2f1c6515522f9f1d0a1196b4badd92fd14593939c00c02efb35f",
  "5_order_delivery_location": "37102bedcec4192c30ef1f005a2a0b365962f7b49214ed9d685c423c6dc410b2",
  "6_audit_log_notification_outbox": "86c64d2b5cde0a4d7ff51ff830972cad1ee92f1225384751f540b95e1c732425",
  "7_order_fingerprint_outbox_lease": "f80834a4bde6717974ebd10370260d96ca0b719e575075af48a5aa441050b50f",
  "8_product_media_photo_key": "da574312c190df3eb59ea23e45d8102440354459ad68ad342640061941263303",
  "9_product_care_details": "c8a293427979b6d0fb383368feb7933588ba6cb5f1223d77bbc11e9f88681b57",
  "9a_product_size_details": "d333b896284b18a285d8d79a39d4c7a120289ed12ac0147e168f9ae69e02f8da",
  "9b_admin_list_indexes": "0611b67dfe4acf9b0c59f5c22942e881b72ec1d95fa0061c6f1c6bcf6e9eeefa",
  "9c_unset_demo_prices": "02575542db4bfe55f0fe1ced3590082b44b3ad40bc00a3b730430b7154b071db",
  "9d_manual_fawran": "550f9e4f6ace92b78c8f2d59f621782fd58f7a996925119000638177dec8ad4f",
  "9e_reseller_inventory": "f2b2efb680afdf24b9ab25b01e661d3a1a7134d96393a8ee00fd96bafcfb7b05",
  "9f_remove_payment_link": "35c4bb73e9b8ee1c587b726fe72d3799d01f6dce65427657597e52133d6364bc",
  "9g_release1_content_discovery": "466081663a8846f024524834f663f144d19d88425e2b25f26ce2282c33d9d1b7",
  "9h_category_hierarchy": "94bb3b2e6a7292b0087db5db2c70804b2d5ab40aa4ee3c1871df5c56851153cb",
  "9i_remove_reseller_inventory": "0837f8eb63a0b61ad1941cfddaed3dc14a3e2fdc8f291064c29d134ba7da093b",
  "9j_archive_delivered_orders": "18af313ed468779f75ba12aa158aa2fd6f47bfc9ddea56a8b3a87374c79b4905",
  "9k_catalogue_photo_framing": "33cdf003b46d747f40f1ae9fc85a8a65741a8ecec63e8e234bbb0f77278f62e9",
  "9l_remove_obsolete_product_fields": "f0754bc33ae9afe57bdd68980bfcd9091579bfd49a948ce79d13540511e9ac9e",
  "9m_review_invitations": "b2dfd2b39979ab9191d4c7225f9f0273f5965a5939400d64d883b74213860681",
  "9n_review_invitation_security": "b43f54bc5a1edf2f10961fa04d1133f4cfac4714a041c2e63be5834812e0e254",
  "9o_outdoor_price_confirmation": "028306a6ad637e8a36065171e5652d6d442021c869862b772f82e2aa4feba00d",
  "9p_care_templates": "d3c3923f4fb1bfa48e7f4fde41086e66835d367b8c0637c4492122ccf0d717cf",
  "9q_optional_order_email": "fc7160960277a8bcb2f0eab38de751846403cb0ceee44f050b3551ccd21e7ee9",
  "9r_order_level_reviews": "f0f5f508c5f988a5cd4c0a4c6ebc1ebe96f89d0871ea0ea702a6435d0b9987fc",
  "9s_outdoor_price_surcharges": "64bd94effe64bf02526b677f129464238c06619d0afd4ebfb850c162ceca4a7c",
  "9t_green_spaces_projects": "669384474714d2634e7080d362f91681dd8dc907ccf35e29d12e995eb0061205",
  "9u_manual_customer_story_consent": "ba97c1345aa2dab4d7e04cf2e6eef5185672959fdd621fe103494472faa20ac3",
};

export function readSqlMigrations(): SqlMigration[] {
  const names = readdirSync(MIGRATION_ROOT, { withFileTypes: true }).filter(x => x.isDirectory()).map(x => x.name).sort();
  if (names.length !== Object.keys(historical).length || names.some(name => !Object.hasOwn(historical, name))) throw new Error("Migration inventory differs from the reviewed SQL register");
  return names.map(name => {
    const raw = readFileSync(join(MIGRATION_ROOT, name, "migration.sql"), "utf8");
    const lf = raw.replace(/\r\n/g, "\n");
    if (sha(lf) !== historical[name]) throw new Error(`Historical migration checksum changed: ${name}`);
    let sql = lf;
    if (name === "9i_remove_reseller_inventory" || name === "9j_archive_delivered_orders") {
      // Only these exact reviewed scripts have outer transactions. Preserve inner DO/BEGIN blocks.
      if (!/^BEGIN;$/m.test(sql) || !/^COMMIT;\s*$/.test(sql.slice(sql.lastIndexOf("\nCOMMIT;") + 1))) throw new Error("Historical transaction wrapper differs");
      sql = sql.replace(/^BEGIN;\n/m, "").replace(/\nCOMMIT;\s*$/, "\n");
    }
    return { name, checksum: sha(raw), accepted: [sha(raw), sha(lf), sha(lf.replace(/\n/g, "\r\n"))], sql };
  });
}

/** Accept only an ordered, completed, checksum-matching prefix. Rolled-back attempts are not applied. */
export function appliedPrefix(migrations: readonly SqlMigration[], history: readonly HistoryRow[]): number {
  const completed = history.filter(row => !row.rolled_back_at);
  for (let i = 0; i < completed.length; i++) {
    const row = completed[i]; const expected = migrations[i];
    if (!expected || row.migration_name !== expected.name || !row.finished_at || !expected.accepted.includes(row.checksum)) {
      throw new Error("Migration ledger contains an incomplete, unknown, duplicate, out-of-order or checksum-mismatched entry");
    }
  }
  return completed.length;
}

const ledger = `CREATE TABLE public."qleaves_schema_migrations" (
  id varchar(36) PRIMARY KEY NOT NULL,
  checksum varchar(64) NOT NULL,
  finished_at timestamptz,
  migration_name varchar(255) NOT NULL,
  logs text,
  rolled_back_at timestamptz,
  started_at timestamptz NOT NULL DEFAULT now(),
  applied_steps_count integer NOT NULL DEFAULT 0
)`;

export async function readMigrationHistory(client: pg.Client): Promise<HistoryRow[] | null> {
  const exists = await client.query<{ ledger: string | null }>(`SELECT to_regclass('public."qleaves_schema_migrations"')::text AS ledger`);
  if (!exists.rows[0]?.ledger) return null;
  return (await client.query<HistoryRow>(`SELECT migration_name, checksum, finished_at, rolled_back_at FROM public."qleaves_schema_migrations" ORDER BY started_at, migration_name, id`)).rows;
}

export async function assertDisposable(client: Pick<pg.Client,"query">, expected: DisposableIdentity) {
  if (!/^qleaves_[a-z0-9_]+$/.test(expected.database) || !Number.isInteger(expected.port) || expected.port < 1024 || expected.port > 65535) throw new Error("Explicit disposable PostgreSQL identity required");
  const dataDir = realpathSync(expected.dataDirectory);
  const parent = dirname(dataDir);
  const temporary = relative(realpathSync(tmpdir()), dirname(parent)) === "" && /^qleaves-(?:pg-test|restore-drill)-/.test(basename(parent));
  let privateRestore = false;
  if (expected.database === "qleaves_restore" && expected.port === 54349 && /^qleaves-local-/.test(basename(parent))) {
    const privateRoot = realpathSync(join(homedir(), "QLeaves-Private-Backups"));
    privateRestore = relative(privateRoot, dirname(parent)) === "";
  }
  if (basename(dataDir) !== "data" || (!temporary && !privateRestore)) throw new Error("Expected a QLeaves disposable cluster directory");
  const { rows } = await client.query<{ database: string; data_dir: string; address: string; port: number; version: number }>(`SELECT current_database() AS database, current_setting('data_directory') AS data_dir, host(inet_server_addr()) AS address, inet_server_port() AS port, current_setting('server_version_num')::integer AS version`);
  const row = rows[0];
  if (!row || row.database !== expected.database || row.port !== expected.port || !["127.0.0.1", "::1"].includes(row.address) || row.version < 170000 || row.version >= 180000 || relative(dataDir, realpathSync(row.data_dir)) !== "") throw new Error("Wrong disposable PostgreSQL cluster");
}

async function assertEmptyPublic(client: pg.Client) {
  const { rows } = await client.query<{ occupied: boolean }>(`SELECT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname <> 'qleaves_schema_migrations' AND c.relkind IN ('r','p','v','m','S','f')) OR EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typtype IN ('e','d')) AS occupied`);
  if (rows[0]?.occupied !== false) throw new Error("Cannot initialize migration history on nonempty public schema");
}

/** Patch 01 intentionally exposes only a verified local runner. No production apply command. */
export async function applyDisposableMigrations(client: pg.Client, identity: DisposableIdentity, through?: number): Promise<{ applied: number; total: number }> {
  const migrations = readSqlMigrations();
  const target = through ?? migrations.length;
  if (!Number.isInteger(target) || target < 1 || target > migrations.length) throw new Error("Invalid migration prefix target");
  await assertDisposable(client, identity);
  const lock = await client.query<{ acquired: boolean }>("SELECT pg_try_advisory_lock(20812, 81210) AS acquired");
  if (!lock.rows[0]?.acquired) throw new Error("Another SQL migration runner is active");
  try {
    for (const role of ["anon", "authenticated"] as const) {
  const result = await client.query(
    "SELECT 1 FROM pg_roles WHERE rolname = $1",
    [role]
  );

  if (result.rows.length === 0) {
    await client.query(`CREATE ROLE ${role} NOLOGIN`);
  }
}
    let history = await readMigrationHistory(client);
    if (history === null) {
      await assertEmptyPublic(client);
      await client.query(ledger);
      history = [];
    }
    const start = appliedPrefix(migrations, history);
    if (start === 0) await assertEmptyPublic(client);
    if (start > target) throw new Error("Migration downgrade is not permitted");
    for (const migration of migrations.slice(start, target)) {
      await client.query("BEGIN");
      try {
        await client.query("SET LOCAL search_path TO public, pg_catalog");
        await client.query("SET LOCAL TIME ZONE 'UTC'");
        await client.query(migration.sql);
        await client.query(`INSERT INTO public."qleaves_schema_migrations" (id, checksum, migration_name, started_at, finished_at, applied_steps_count) VALUES ($1,$2,$3,transaction_timestamp(),clock_timestamp(),1)`, [randomUUID(), migration.checksum, migration.name]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      }
    }
    const finalHistory = await readMigrationHistory(client);
    if (!finalHistory || appliedPrefix(migrations, finalHistory) !== target) throw new Error("Migration ledger verification failed");
    return { applied: target - start, total: target };
  } finally { await client.query("SELECT pg_advisory_unlock(20812, 81210)"); }
}
