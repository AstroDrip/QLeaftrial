// Explicit read-only target. Expected structural manifest comes from independently replayed historical SQL.
import pg from "pg";
import { pathToFileURL } from "node:url";
import { databaseConnection } from "../src/lib/database-connection.js";
import { releaseConnection } from "./inspect-release.js";
import { readSchemaManifest, schemaDifferences } from "./pg-schema-manifest.js";
import { startDisposablePostgres } from "./disposable-postgres.js";

export function schemaCheckConnection(raw: string): pg.ClientConfig {
  const target = new URL(raw);
  if (["127.0.0.1", "localhost", "[::1]"].includes(target.hostname)) {
    if (!["postgresql:", "postgres:"].includes(target.protocol) || !target.username || !target.pathname || target.pathname === "/" || !target.port || target.search || target.hash) throw new Error("Expected an explicit local PostgreSQL session URL");
    return { connectionString: raw, ssl: false };
  }
  return databaseConnection(releaseConnection(raw));
}

async function main() {
  const raw = process.env.DIRECT_URL?.trim();
  if (!raw) throw new Error("Set DIRECT_URL to the confirmed session/direct PostgreSQL connection first.");
  const connection = schemaCheckConnection(raw);
  const expected = await startDisposablePostgres("qleaves_schema_reference", 54359);
  try {
    const reference = expected.client();
    const actual = new pg.Client({ ...connection, connectionTimeoutMillis: 15_000, statement_timeout: 30_000 });
    try {
      await reference.connect();
      await actual.connect();
      const differences = schemaDifferences(await readSchemaManifest(reference), await readSchemaManifest(actual));
      if (differences.length) {
        console.log(`RESULT: ${differences.length} structural differences (exit 2). No SQL applied.`);
        // Do not log default expressions/index definitions from a live database; these might contain sensitive values.
        const byKind = new Map<string, number>();
        for (const difference of differences) {
          const kind = difference.split(":", 1)[0];
          byKind.set(kind, (byKind.get(kind) ?? 0) + 1);
        }
        for (const [kind, count] of byKind) console.log(`${kind}: ${count}`);
        process.exitCode = 2;
      } else console.log("RESULT: PostgreSQL structural manifest matches historical migration replay. Grants, RLS, Storage and provider-specific objects require separate inspection.");
    } finally { await Promise.allSettled([reference.end(), actual.end()]); }
  } finally { await expected.close(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await main(); }
  catch { console.error("Schema comparison failed. Verify target, CA and disposable PostgreSQL availability. No target writes made."); process.exitCode = 1; }
}
