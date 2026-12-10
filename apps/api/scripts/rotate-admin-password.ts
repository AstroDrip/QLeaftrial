// Explicit operator action only. No seed, catalogue import, or migration.
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import argon2 from "argon2";
import pg from "pg";
import { releaseConnection } from "./inspect-release.js";
import { databaseConnection } from "../src/lib/database-connection.js";

export function rotationTarget(raw: string, project: string): string {
  const url = new URL(releaseConnection(raw));
  const ref = url.hostname.startsWith("db.") ? url.hostname.split(".")[1] : decodeURIComponent(url.username).split(".").slice(1).join(".");
  if (!/^[a-z0-9]{20}$/.test(project) || ref !== project) throw new Error("Verified project reference does not match connection");
  return url.toString();
}

export async function rotateAdmin(db: pg.Client, passwordHash: string, email?: string): Promise<number> {
  await db.query("BEGIN");
  try {
    await db.query("SET LOCAL lock_timeout='10s'; SET LOCAL statement_timeout='30s'; LOCK TABLE public.\"AdminUser\", public.\"Session\" IN EXCLUSIVE MODE");
    const admins = await db.query<{ id: string; name: string }>('SELECT id, name FROM public."AdminUser" WHERE ($1::text IS NULL OR lower(email)=lower($1))', [email || null]);
    if (admins.rows.length !== 1) throw new Error("Select exactly one existing administrator; no changes made");
    const admin = admins.rows[0];
    const updated = await db.query('UPDATE public."AdminUser" SET "passwordHash"=$1, "updatedAt"=now() WHERE id=$2', [passwordHash, admin.id]);
    if (updated.rowCount !== 1) throw new Error("Administrator changed unexpectedly");
    const sessions = await db.query('DELETE FROM public."Session" WHERE "adminUserId"=$1', [admin.id]);
    await db.query('INSERT INTO public."AdminAuditLog" (id,"adminUserId","adminName",action,detail,"createdAt") VALUES ($1,$2,$3,$4,$5,now())', [randomUUID(), admin.id, "Operator", "admin.password.rotate", JSON.stringify({ sessionsInvalidated: sessions.rowCount })]);
    await db.query("COMMIT");
    return sessions.rowCount ?? 0;
  } catch (error) { await db.query("ROLLBACK").catch(() => undefined); throw error; }
}

async function main() {
  if (process.argv[2] !== "--approved-rotate-existing-admin") throw new Error("Explicit rotation approval required");
  const password = process.env.QLEAVES_ROTATION_PASSWORD;
  delete process.env.QLEAVES_ROTATION_PASSWORD;
  if (!password || password.length < 16 || password.length > 200 || password.trim() !== password) throw new Error("Use a new unique password of 16–200 characters, with no surrounding whitespace");
  const url = rotationTarget(process.env.RELEASE_DATABASE_URL ?? "", process.env.QLEAVES_RELEASE_PROJECT_REF ?? "");
  const hash = await argon2.hash(password);
  const db = new pg.Client({ ...databaseConnection(url), connectionTimeoutMillis: 15_000 });
  try {
    await db.connect();
    const count = await rotateAdmin(db, hash, process.env.QLEAVES_ADMIN_EMAIL?.trim());
    console.log(`RESULT: SUCCESS - existing administrator password rotated; ${count} sessions invalidated. No catalogue or settings changes.`);
  } finally { await db.end(); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(() => { console.error("RESULT: FAILED - rotation not confirmed. Check project, connection, certificate and account selection locally; do not retry blindly after connection loss."); process.exitCode = 1; });
}
