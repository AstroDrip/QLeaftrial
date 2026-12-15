import { createHash } from "node:crypto";
import pg from "pg";
import { databaseConnection } from "./database-connection.js";
import { parseUtcTimestamp } from "./pg-values.js";

const types = {
  getTypeParser(oid: number, format?: "text" | "binary") {
    if (oid === 1114 && (!format || format === "text")) return parseUtcTimestamp;
    return pg.types.getTypeParser(oid, format);
  },
};

type PoolState = { pool: pg.Pool; fingerprint: string; closing?: Promise<void> };
const shared = globalThis as typeof globalThis & { qleavesSqlPoolState?: PoolState };

function positiveInteger(value: string, maximum: number, option: string): number {
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < 1 || number > maximum) {
    throw new Error(`Invalid PostgreSQL ${option}`);
  }
  return number;
}

/** Interpret legacy Prisma options deliberately. pg has no automatic named statement cache. */
export function runtimePoolOptions(env: NodeJS.ProcessEnv = process.env): pg.PoolConfig {
  const provider = env.QLEAVES_DATABASE_PROVIDER;
  if ((provider !== undefined && provider !== "postgresql") || (env.NODE_ENV === "production" && provider !== "postgresql")) {
    throw new Error("PostgreSQL is required; QLEAVES_DATABASE_PROVIDER=postgresql is required in production");
  }
  if (!env.DATABASE_URL?.trim()) throw new Error("DATABASE_URL is required");
  let url: URL;
  try { url = new URL(env.DATABASE_URL); } catch { throw new Error("Invalid PostgreSQL connection URL"); }
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname || !url.username || !url.pathname || url.pathname === "/" || url.hash) throw new Error("Invalid PostgreSQL connection URL");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (env.NODE_ENV === "test" && !local) throw new Error("Tests require loopback PostgreSQL");
  if (env.VERCEL === "1" && local) throw new Error("Vercel PostgreSQL must not use loopback");
  let legacyMax: number | undefined;
  let timeout = 10_000;
  let sslRequested = false;
  const timeoutValues: number[] = [];
  const seen = new Set<string>();
  for (const [key, value] of [...url.searchParams]) {
    if (key !== key.toLowerCase() || seen.has(key)) throw new Error("Unsupported or duplicate PostgreSQL URL option");
    seen.add(key);
    switch (key) {
      case "schema": if (value !== "public") throw new Error("Only the public PostgreSQL schema is supported"); break;
      case "connection_limit": legacyMax = Math.min(positiveInteger(value, 1_000_000, key), 5); break;
      case "pool_timeout": case "connect_timeout": timeoutValues.push(positiveInteger(value, 60, key) * 1000); break;
      case "pgbouncer": if (!["true", "false"].includes(value)) throw new Error("Invalid PostgreSQL pgbouncer option"); break;
      case "statement_cache_size": if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error("Invalid PostgreSQL statement_cache_size"); break;
      case "application_name": continue;
      case "sslmode":
        if (local && value === "disable") break;
        if (!["require", "verify-ca", "verify-full"].includes(value)) throw new Error("Unsupported PostgreSQL SSL mode");
        sslRequested = true;
        continue;
      case "sslaccept": if (value !== "strict") throw new Error("Unsupported PostgreSQL SSL policy"); sslRequested = true; continue;
      default: throw new Error("Unsupported PostgreSQL URL option");
    }
    url.searchParams.delete(key);
  }
  if (timeoutValues.length) timeout = Math.min(...timeoutValues);
  // A single pg timeout bounds both waiting for a pooled connection and opening a connection.
  const requested = env.DB_POOL_MAX?.trim();
  const explicitMax = requested ? Math.min(positiveInteger(requested, 1_000_000, "DB_POOL_MAX"), 5) : undefined;
  const max = explicitMax === undefined ? (legacyMax ?? 1) : Math.min(explicitMax, legacyMax ?? 5);
  const connection = databaseConnection(url.toString(), env.QLEAVES_DATABASE_CA ?? "");
  if (local && sslRequested) throw new Error("TLS-enabled local connections require an explicit supported policy");
  // Disable inherited PGSSLMODE for the disposable local case; remote SSL is always verified.
  return { ...connection, ...(local ? { ssl: false } : {}), types, max, idleTimeoutMillis: 10_000, connectionTimeoutMillis: timeout, keepAlive: true, allowExitOnIdle: true };
}

export function getPool(): pg.Pool {
  const options = runtimePoolOptions();
  // Do not log/store a second plaintext DSN. Detect accidental environment changes before reusing a pool.
  const fingerprint = createHash("sha256").update(JSON.stringify(options)).digest("hex");
  const current = shared.qleavesSqlPoolState;
  if (current) {
    if (current.closing || current.pool.ending) throw new Error("PostgreSQL pool is closing");
    if (current.fingerprint !== fingerprint) throw new Error("PostgreSQL configuration changed while a pool is active");
    return current.pool;
  }
  const pool = new pg.Pool(options);
  pool.on("error", () => console.error("PostgreSQL idle connection failed"));
  shared.qleavesSqlPoolState = { pool, fingerprint };
  return pool;
}

export async function closePool(): Promise<void> {
  const current = shared.qleavesSqlPoolState;
  if (!current) return;
  current.closing ??= current.pool.ending ? Promise.resolve() : current.pool.end();
  try { await current.closing; }
  finally { if (shared.qleavesSqlPoolState === current) delete shared.qleavesSqlPoolState; }
}
