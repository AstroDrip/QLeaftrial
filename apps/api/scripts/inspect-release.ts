// Batch C read-only production checkpoint. Never loads .env, applies schema changes or writes to Supabase.
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import pg from "pg";
import { databaseConnection } from "../src/lib/database-connection.js";
import { backupMigrations, repositoryMigrations, readBackup, assertLocalUpgrade, assertReviewInvitationSecurity, archiveMigration, framingMigration, productCleanupMigration, type Backup } from "./backup.js";

type Phase = "pre" | "post" | "pre-inventory" | "pre-framing" | "pre-cleanup";
const removal = "9i_remove_reseller_inventory";

export function validateReleaseBoundary(history: unknown[], tables: string[], orderItemColumns: string[], statuses: string[], phase: Phase, orderColumns: string[], mediaColumns: string[], productColumns: string[], reviewColumns: string[]) {
  // Reuse the same checksum/prefix validation that already passed the actual backup drill.
  const backup: Backup = { format: "qleaves-backup-1", createdAt: "", source: "", tables: {
    qleaves_schema_migrations: { rows: history.length, fingerprint: "", data: history },
  } };
  const applied = backupMigrations(backup);
  const pending = repositoryMigrations().slice(applied.length);
  const legacyPending =
    phase === "pre-inventory" ? [removal, archiveMigration, framingMigration, productCleanupMigration] :
    phase === "pre" ? [archiveMigration, framingMigration, productCleanupMigration] :
    phase === "pre-framing" ? [framingMigration, productCleanupMigration] :
    phase === "pre-cleanup" ? [productCleanupMigration] : [];

  const expected = phase === "post"
    ? []
    : [...legacyPending, "9m_review_invitations", "9n_review_invitation_security", "9o_outdoor_price_confirmation", "9p_care_templates", "9q_optional_order_email", "9r_order_level_reviews", "9s_outdoor_price_surcharges", "9t_green_spaces_projects", "9u_manual_customer_story_consent"];
  if (JSON.stringify(pending) !== JSON.stringify(expected)) throw new Error("Unexpected pending migration set for the requested phase");
  if (orderColumns.includes("archivedAt") !== (["post", "pre-framing", "pre-cleanup"].includes(phase))) throw new Error("Unexpected Order archive column state");
  if (mediaColumns.includes("catalogueCrop") !== (["post", "pre-cleanup"].includes(phase))) throw new Error("Unexpected ProductMedia crop column state");
  for (const name of ["AdminAuditLog", "AdminUser", "BlogArticle", "BlogImage", "Category", "NotificationOutbox", "Order", "OrderDeliveryLocation", "OrderItem", "Product", "ProductCategory", "ProductMedia", "RateLimitBucket", "Review", "Session", "StoreSettings", "qleaves_schema_migrations"]) {
    if (!tables.includes(name)) throw new Error(`Unexpected missing application table: ${name}`);
  }
  const invitationExpected = phase === "post";
  if (tables.includes("ReviewInvitation") !== invitationExpected) throw new Error("Unexpected ReviewInvitation table state");
  if (tables.includes("OrderReviewInvitation") !== invitationExpected) throw new Error("Unexpected OrderReviewInvitation table state");
  if (tables.includes("ReviewProduct") !== invitationExpected) throw new Error("Unexpected ReviewProduct table state");
  if (tables.includes("CareTemplate") !== invitationExpected) throw new Error("Unexpected CareTemplate table state");
  if (reviewColumns.includes("orderItemId") !== invitationExpected) throw new Error("Unexpected Review.orderItemId column state");
  if (reviewColumns.includes("orderId") !== invitationExpected) throw new Error("Unexpected Review.orderId column state");
  if (orderItemColumns.includes("priceSurchargeQar") !== invitationExpected) throw new Error("Unexpected OrderItem.priceSurchargeQar column state");
  if (tables.includes("ProductSpace") !== (phase !== "post")) throw new Error("Unexpected ProductSpace table state");
  for (const name of ["costPrice", "compareAtPriceQar", "potIncluded", "placement"]) {
    if (productColumns.includes(name) !== (phase !== "post")) throw new Error(`Unexpected Product column state: ${name}`);
  }
  for (const name of ["Inventory", "InventoryMovement"]) {
    if (tables.includes(name) !== (phase === "pre-inventory")) throw new Error(`Unexpected table state: ${name}`);
  }
  for (const name of ["reservedQuantity", "fulfilledQuantity"]) {
    if (orderItemColumns.includes(name) !== (phase === "pre-inventory")) throw new Error(`Unexpected OrderItem column state: ${name}`);
  }
  const expectedStatuses = phase === "pre-inventory" ? ["PENDING", "CONFIRMED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"] : ["PENDING", "CONFIRMED", "DELIVERED", "CANCELLED"];
  if (JSON.stringify(statuses) !== JSON.stringify(expectedStatuses)) throw new Error("Unexpected OrderStatus enum values");
  return { applied: applied.length, pending };
}

export async function inspectRelease(db: pg.Client, phase: Phase) {
  await db.query("begin transaction isolation level repeatable read read only");
  try {
    const history = (await db.query('select migration_name, checksum, finished_at, rolled_back_at from public."qleaves_schema_migrations"')).rows;
    const tables = (await db.query("select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by table_name")).rows.map(r => String(r.table_name));
    const columns = (await db.query("select table_name, column_name, data_type, udt_name, is_nullable from information_schema.columns where table_schema='public' order by table_name, ordinal_position")).rows;
    const statuses = (await db.query("select e.enumlabel from pg_enum e join pg_type t on t.oid=e.enumtypid join pg_namespace n on n.oid=t.typnamespace where n.nspname='public' and t.typname='OrderStatus' order by e.enumsortorder")).rows.map(r => String(r.enumlabel));
    const boundary = validateReleaseBoundary(history, tables, columns.filter(r => r.table_name === "OrderItem").map(r => String(r.column_name)), statuses, phase, columns.filter(r => r.table_name === "Order").map(r => String(r.column_name)), columns.filter(r => r.table_name === "ProductMedia").map(r => String(r.column_name)), columns.filter(r => r.table_name === "Product").map(r => String(r.column_name)), columns.filter(r => r.table_name === "Review").map(r => String(r.column_name)));
    const archiveColumn = columns.find(r => r.table_name === "Order" && r.column_name === "archivedAt");
    if (["post", "pre-framing", "pre-cleanup"].includes(phase) && (archiveColumn?.data_type !== "timestamp without time zone" || archiveColumn?.is_nullable !== "YES")) throw new Error("Unexpected Order archive column type");
    const cropColumn = columns.find(r => r.table_name === "ProductMedia" && r.column_name === "catalogueCrop");
    if (["post", "pre-cleanup"].includes(phase) && (cropColumn?.data_type !== "text" || cropColumn?.is_nullable !== "YES")) throw new Error("Unexpected ProductMedia crop column type");
    const counts: Record<string, number> = {};
    for (const table of ["Product", "ProductMedia", "Category", "ProductCategory", "Order", "OrderItem", "Inventory", "InventoryMovement"]) {
      if (tables.includes(table)) counts[table] = Number((await db.query(`select count(*)::int as count from public."${table}"`)).rows[0].count);
    }
    const orderStatuses = (await db.query('select status::text as status, count(*)::int as count from public."Order" group by status order by status')).rows;
    const security = (await db.query("select c.relname as table_name, c.relrowsecurity as rls, c.relforcerowsecurity as forced from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p') order by c.relname")).rows;
    if (phase === "post") {
      await assertReviewInvitationSecurity(db);
      await assertReviewInvitationSecurity(db, "CareTemplate");
      await assertReviewInvitationSecurity(db, "OrderReviewInvitation");
      await assertReviewInvitationSecurity(db, "ReviewProduct");
    }
    const policies = (await db.query("select schemaname, tablename, count(*)::int as count from pg_policies where schemaname in ('public','storage') group by schemaname, tablename order by schemaname, tablename")).rows;
    const unvalidated = (await db.query("select count(*)::int as count from pg_constraint c join pg_namespace n on n.oid=c.connamespace where n.nspname='public' and not c.convalidated")).rows[0].count;
    await db.query("commit");
    return { phase, ...boundary, tables, counts, orderStatuses, security, policies, unvalidatedConstraints: unvalidated };
  } catch (error) {
    await db.query("rollback").catch(() => undefined);
    throw error;
  }
}

// Explicit target only: no fallback to DATABASE_URL, no credentials on command line, no transaction pooler.
export function releaseConnection(raw: string): string {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("Expected a valid Supabase session/direct connection URL"); }
  if (!["postgresql:", "postgres:"].includes(url.protocol) || !url.username || !url.password || url.pathname !== "/postgres" || (url.port && url.port !== "5432") || url.hash || !/^(?:[a-z0-9-]+\.pooler\.supabase\.com|db\.[a-z0-9]+\.supabase\.co)$/.test(url.hostname)) throw new Error("Use a Supabase direct/session connection on port 5432");
  // Do not permit URL parameters to override the explicit TLS configuration.
  if ([...url.searchParams].some(([key, value]) => key !== "sslmode" || value !== "verify-full")) throw new Error("Use the base connection URL, without pooler or SSL override parameters");
  url.search = "";
  return url.toString();
}

async function main() {
  const [mode, first, second] = process.argv.slice(2);
  if (mode === "compare" && first && second) {
    const before = readBackup(first), after = readBackup(second);
    if (before.source !== after.source) throw new Error("Backup source hosts differ");
    const pending = repositoryMigrations().slice(backupMigrations(before).length);
    if (!pending.includes(archiveMigration) && !pending.includes(removal) && !pending.includes(framingMigration) && !pending.includes(productCleanupMigration)) throw new Error("Expected a pre-upgrade backup");
    assertLocalUpgrade(before, after);
    console.log("RESULT: SUCCESS - retained rows match; reviewed migration changes found. The removed product fields and ProductSpace require the original backup for recovery.");
    return;
  }
  if (mode !== "pre" && mode !== "post" && mode !== "pre-inventory" && mode !== "pre-framing" && mode !== "pre-cleanup") throw new Error("Use inspect-release.ts pre|post|pre-inventory|pre-framing|pre-cleanup or compare <before.json.gz> <after.json.gz>");
  const raw = process.env.RELEASE_DATABASE_URL;
  if (!raw) throw new Error("Set RELEASE_DATABASE_URL using the concealed session/direct connection prompt");
  const db = new pg.Client({ ...databaseConnection(releaseConnection(raw)), connectionTimeoutMillis: 15_000, statement_timeout: 30_000 });
  try {
    await db.connect();
    console.log(JSON.stringify(await inspectRelease(db, mode), null, 2));
    console.log("RESULT: SUCCESS - migration boundary verified; full schema/policy/Storage inspection remains separate.");
  } finally { await db.end(); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch(error => {
    // Never print arbitrary connection errors or a private file's contents.
    const message = error instanceof Error ? error.message : "Unknown error";
    const safe = /^(?:Unexpected |Expected |Use |Set |Backup |Migration checksum differs:|(?:Inventory|InventoryMovement|Product|ProductMedia|Order|OrderItem|Category|ProductCategory|qleaves_schema_migrations):)/.test(message);
    console.error(`RESULT: FAILED - ${safe ? message : "Connection, file or verification failure; inspect locally without exposing credentials"}`);
    process.exitCode = 1;
  });
}
