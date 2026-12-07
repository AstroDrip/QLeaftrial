// First production administrator only. Uses the existing Argon2/password-login model.
// Never runs the development seed or resets an existing account.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import pg from 'pg';
import argon2 from 'argon2';

process.loadEnvFile(fileURLToPath(new URL('../../apps/api/.env', import.meta.url)));
const email = process.env.QLEAVES_ADMIN_EMAIL?.trim();
const password = process.env.QLEAVES_ADMIN_SEED_PASSWORD;
if (!process.argv.includes('--create-first-admin')) throw new Error('Explicit --create-first-admin required');
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.endsWith('.local')) throw new Error('Set a production QLEAVES_ADMIN_EMAIL locally');
if (!password || password.trim().length < 12) throw new Error('Set a new QLEAVES_ADMIN_SEED_PASSWORD of at least 12 characters locally');
if (!process.env.QLEAVES_RECOVERY_CA_FILE) throw new Error('Verified Supabase CA file required');
const target = new URL(process.env.DIRECT_URL);
const ref = new URL(process.env.SUPABASE_URL).hostname.split('.')[0];
const project = target.hostname.startsWith('db.') ? target.hostname.split('.')[1] : decodeURIComponent(target.username).split('.').slice(1).join('.');
if (process.env.QLEAVES_DATABASE_PROVIDER !== 'postgresql' || project !== ref || createHash('sha256').update(ref+'|'+target.pathname+'|public').digest('hex') !== 'e497fffd42b4e0907e2502c6b667109ef5cec924c9650320162a733c98b73531') throw new Error('Production target mismatch');
const passwordHash = await argon2.hash(password);
const db = new pg.Client({ connectionString: process.env.DIRECT_URL, ssl: { rejectUnauthorized: true, ca: fs.readFileSync(process.env.QLEAVES_RECOVERY_CA_FILE,'utf8') }, connectionTimeoutMillis: 15000 });
try {
  await db.connect();
  await db.query("BEGIN; SET LOCAL lock_timeout='10s'; SET LOCAL statement_timeout='30s'; LOCK TABLE public.\"AdminUser\" IN EXCLUSIVE MODE");
  if (Number((await db.query('SELECT count(*) FROM public."AdminUser"')).rows[0].count) !== 0) throw new Error('Existing production administrators found; no changes made');
  await db.query('INSERT INTO public."AdminUser" (id,email,name,"passwordHash","createdAt","updatedAt") VALUES ($1,$2,$3,$4,now(),now())', [randomUUID(),email,'QLeaves Admin',passwordHash]);
  await db.query('COMMIT');
  console.log('First production admin created; no catalogue, inventory, settings or existing accounts changed.');
} catch (error) {
  await db.query('ROLLBACK').catch(() => {});
  console.error(error.code || (error.constructor.name === 'Error' ? error.message : error.name));
  process.exitCode=1;
} finally { await db.end(); }
