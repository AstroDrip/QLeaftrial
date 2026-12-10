// The pg URL parser can replace an explicit ssl object when SSL query parameters
// are present. Use one explicit policy for runtime, release builds and backups.
import { rootCertificates } from "node:tls";

export function databaseConnection(raw: string, ca = process.env.QLEAVES_DATABASE_CA) {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("Invalid PostgreSQL connection URL"); }
  if (!["postgresql:", "postgres:"].includes(url.protocol) || !url.hostname) throw new Error("Invalid PostgreSQL connection URL");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (local) return { connectionString: raw }; // disposable development PostgreSQL
  for (const [key, value] of url.searchParams) {
    const name = key.toLowerCase();
    if (name === "sslmode" && ["require", "verify-ca", "verify-full"].includes(value)) continue;
    if (name === "sslaccept" && value === "strict") continue;
    if (!["pgbouncer", "connection_limit", "pool_timeout", "connect_timeout", "statement_cache_size", "schema", "application_name"].includes(name)) throw new Error("Unsupported PostgreSQL URL option; use the project URL and QLEAVES_DATABASE_CA for TLS");
  }
  // Drop recognized URL TLS options so pg cannot replace the verified SSL object.
  for (const key of [...url.searchParams.keys()]) {
    if (["sslmode", "sslaccept"].includes(key.toLowerCase())) url.searchParams.delete(key);
  }
  const certificate = ca?.trim();
  if (certificate && (!certificate.includes("-----BEGIN CERTIFICATE-----") || !certificate.includes("-----END CERTIFICATE-----"))) throw new Error("QLEAVES_DATABASE_CA must contain a PEM certificate, not a path");
  return {
    connectionString: url.toString(),
    ssl: { rejectUnauthorized: true as const, ...(certificate ? { ca: [...rootCertificates, certificate] } : {}) },
  };
}
