import argon2 from "argon2";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { rows, first, execute, transaction } from "../../lib/db-query.js";

const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

type AdminRecord = {
  id: string;
  name: string;
  passwordHash: string;
};

const MAX_ADMIN_ACCOUNTS = 10;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function authenticatePassword(password: string): Promise<{
  token: string;
  admin: { name: string };
} | null> {
  // Every admin account is checked, not only the oldest: with two accounts (for example one re-seeded with a
  // new password) the newer password must work too. Database errors propagate and become a 503, never
  // an "Invalid credentials" answer.
  const admins = await rows<AdminRecord>('SELECT "id", "name", "passwordHash" FROM public."AdminUser" ORDER BY "createdAt" ASC LIMIT $1', [MAX_ADMIN_ACCOUNTS]);

  let admin: AdminRecord | null = null;
  for (const candidate of admins) {
    if (await argon2.verify(candidate.passwordHash, password)) { admin = candidate; break; }
  }
  if (!admin) {
    return null;
  }

  // Password verification is expensive and happens outside the transaction. Recheck the
  // verified hash under a row lock before issuing a session: a concurrent operator rotation
  // must not allow a late login with the old password to survive session invalidation.
  const verified = admin;
  const token = randomBytes(32).toString("base64url");
  const issued = await transaction(async tx => {
    const current = await first<{ passwordHash: string }>('SELECT "passwordHash" FROM public."AdminUser" WHERE "id"=$1 FOR SHARE', [verified.id], tx);
    if (current?.passwordHash !== verified.passwordHash) return false;
    const now = new Date();
    await execute('DELETE FROM public."Session" WHERE "expiresAt" <= $1', [now], tx);
    await execute('INSERT INTO public."Session" ("id","tokenHash","adminUserId","expiresAt","updatedAt") VALUES ($1,$2,$3,$4,$5)', [randomUUID(), hashToken(token), verified.id, new Date(now.getTime() + SESSION_DURATION_MS), now], tx);
    return true;
  });
  if (!issued) return null;

  return { token, admin: { name: admin.name } };
}

export async function sessionForToken(token: string | null): Promise<{
  id: string;
  name: string;
} | null> {
  if (!token) return null;

  const session = await first<{ tokenHash: string; expiresAt: Date; id: string; name: string }>(`SELECT s."tokenHash", s."expiresAt", a."id", a."name" FROM public."Session" s JOIN public."AdminUser" a ON a."id"=s."adminUserId" WHERE s."tokenHash"=$1`, [hashToken(token)]);
  if (!session) return null;
  if (session.expiresAt <= new Date()) {
    await execute('DELETE FROM public."Session" WHERE "tokenHash"=$1 AND "expiresAt" <= $2', [session.tokenHash, new Date()]);
    return null;
  }
  return { id: session.id, name: session.name };
}

export async function deleteSession(token: string | null): Promise<void> {
  if (token) await execute('DELETE FROM public."Session" WHERE "tokenHash"=$1', [hashToken(token)]);
}
