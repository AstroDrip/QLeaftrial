import { randomBytes } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import pg from "pg";
import EmbeddedPostgres from "embedded-postgres";
import { applyDisposableMigrations, assertDisposable, type DisposableIdentity } from "./sql-migrations.js";

/** Disposable tooling clusters only. Never consume DATABASE_URL or load an ignored .env. */
export async function startDisposablePostgres(database: string, port: number, onLog?: (message: string) => void, onPhase?: (phase: string) => void) {
  if (!/^qleaves_[a-z0-9_]+$/.test(database) || !Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Invalid disposable cluster settings");
  const directory = mkdtempSync(join(tmpdir(), "qleaves-pg-test-"));
  const dataDirectory = join(directory, "data");
  const password = randomBytes(24).toString("hex");
  const url = `postgresql://postgres:${password}@127.0.0.1:${port}/${database}`;
  const identity: DisposableIdentity = { database, port, dataDirectory };
  const server = new EmbeddedPostgres({ databaseDir: dataDirectory, user: "postgres", password, port, persistent: false, initdbFlags: ["--encoding=UTF8", "--locale=C"], onLog: onLog ?? (() => undefined) });
  let startAttempted = false;
  let closing: Promise<void> | undefined;
  function close(): Promise<void> {
    return closing ??= (async () => {
      // If stop fails, retain the directory rather than removing a possibly running cluster.
      if (startAttempted) await server.stop();
      rmSync(directory, { recursive: true, force: true });
    })();
  }
  function client() { return new pg.Client({ connectionString: url, ssl: false, connectionTimeoutMillis: 5000 }); }
  try {
    onPhase?.("initialise");
    await server.initialise();
    onPhase?.("initialise-done");
    writeFileSync(join(dataDirectory, "postgresql.auto.conf"), "listen_addresses = '127.0.0.1'\n");
    writeFileSync(join(dataDirectory, "pg_hba.conf"), "host all all 127.0.0.1/32 scram-sha-256\n");
    startAttempted = true;
    const adminUrl = url.replace(/\/[^/]+$/, "/postgres");
    const ready = (async () => {
      const deadline = Date.now() + 30_000;
      while (Date.now() < deadline) {
        const client = new pg.Client({ connectionString: adminUrl, ssl: false, connectionTimeoutMillis: 750 });
        try {
          await client.connect();
          await client.query("SELECT 1");
          return;
        } catch {
          await client.end().catch(() => undefined);
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      }
      throw new Error("Embedded PostgreSQL did not become ready");
    })();
    onPhase?.("start-race");
    await Promise.race([server.start(), ready]);
    onPhase?.("ready");
    const admin = new pg.Client({ connectionString: adminUrl, ssl: false, connectionTimeoutMillis: 5000 });
    try {
      onPhase?.("admin-connect");
      await admin.connect();
      onPhase?.("admin-query");
      const result = await admin.query<{ dir: string; port: number; address: string }>("SELECT current_setting('data_directory') AS dir, inet_server_port() AS port, host(inet_server_addr()) AS address");
      const actual = result.rows[0];
      if (!actual || relative(realpathSync(dataDirectory), realpathSync(actual.dir)) !== "" || actual.port !== port || actual.address !== "127.0.0.1") throw new Error("Wrong disposable cluster");
      onPhase?.("create-database");
      await admin.query(`CREATE DATABASE "${database}"`); // database name checked against closed ASCII pattern above
      onPhase?.("database-created");
    } finally { await admin.end(); }
    const db = client();
    try {
      onPhase?.("test-db-connect");
      await db.connect();
      onPhase?.("migrations");
      await applyDisposableMigrations(db, identity);
      onPhase?.("migrations-done");
    }
    finally { await db.end(); }
    onPhase?.("done");
    return { url, identity, client, close, async verify(db: pg.Client) { await assertDisposable(db, identity); } };
  } catch (error) { await close(); throw error; }
}
