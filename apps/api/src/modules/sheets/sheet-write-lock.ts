import pg from "pg";
import { databaseConnection } from "../../lib/database-connection.js";
import { SheetsError } from "./google-auth.js";

// Row positions are shared by every order. Serialize all app writers, not just jobs for the same order.
// A separate short-lived connection avoids holding the checkout pool's only connection during Google I/O.
let localBusy = false;
export async function withSheetWrite<T>(write: () => Promise<T>): Promise<T> {
  if (localBusy) throw new SheetsError("SHEETS_BUSY");
  localBusy = true;
  let connection: pg.Client | undefined;
  let connected = false;
  try {
    if (process.env.QLEAVES_DATABASE_PROVIDER === "postgresql") {
      connection = new pg.Client({ ...databaseConnection(process.env.DATABASE_URL!), connectionTimeoutMillis: 5000 });
      // Idle transport errors must not crash the API process. The operation still fails on query errors.
      connection.on("error", () => undefined);
      await connection.connect();
      connected = true;
      await connection.query("BEGIN");
      await connection.query("SET LOCAL idle_in_transaction_session_timeout = '90s'");
      const result = await connection.query<{ acquired: boolean }>("SELECT pg_try_advisory_xact_lock(20812, 81209) AS acquired");
      if (!result.rows[0]?.acquired) throw new SheetsError("SHEETS_BUSY");
    }
    return await write();
  } finally {
    if (connection) { if (connected) await connection.query("ROLLBACK").catch(() => undefined); await connection.end().catch(() => undefined); }
    localBusy = false;
  }
}
