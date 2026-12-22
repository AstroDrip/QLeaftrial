// Explicit, guarded catalogue-only execution. Default mode is read-only preflight.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import pg from 'pg';
import { buildExecutionSql } from './recovery-sql.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const here = path.dirname(fileURLToPath(import.meta.url));
const expectedTarget = 'e497fffd42b4e0907e2502c6b667109ef5cec924c9650320162a733c98b73531';
const hash = value => createHash('sha256').update(value).digest('hex');
const ident = value => '"' + value.replaceAll('"', '""') + '"';
process.loadEnvFile(path.join(root, 'apps/api/.env'));
const apply = process.argv.includes('--apply');
if (apply && !process.argv.includes('--deployed-zero-stock-guard')) throw new Error('Verify deployed zero-stock guard before applying');
const certificate = process.env.QLEAVES_RECOVERY_CA_FILE;
if (!certificate) throw new Error('Set QLEAVES_RECOVERY_CA_FILE to the official Supabase CA certificate');
const ssl = { rejectUnauthorized: true, ca: fs.readFileSync(certificate, 'utf8') };
const urls = [process.env.DATABASE_URL, process.env.DIRECT_URL].map(value => new URL(value));
const reference = new URL(process.env.SUPABASE_URL).hostname.split('.')[0];
const project = url => url.hostname.startsWith('db.') ? url.hostname.split('.')[1] : decodeURIComponent(url.username).split('.').slice(1).join('.');
if (process.env.QLEAVES_DATABASE_PROVIDER !== 'postgresql' || urls.some(url => project(url) !== reference || url.pathname !== urls[0].pathname || (url.searchParams.get('schema') || 'public') !== 'public') || hash(reference + '|' + urls[0].pathname + '|public') !== expectedTarget) throw new Error('Target configuration changed; stop for review');
const manifest = JSON.parse(fs.readFileSync(path.join(here, 'restore-manifest.json'), 'utf8'));
const sql = fs.readFileSync(path.join(here, 'qleaves-production-restore.sql'), 'utf8');
if (hash(sql) !== manifest.sqlSha256 || hash(fs.readFileSync(path.join(root, 'qleaves-recovery-20261207.db'))) !== manifest.sourceSha256) throw new Error('Reviewed SQL or protected source fingerprint changed');
const targets = ['Product', 'ProductMedia', 'Inventory', 'ProductCategory'];
const db = new pg.Client({ connectionString: process.env.DIRECT_URL, ssl, connectionTimeoutMillis: 15000, statement_timeout: 120000 });
const runtime = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl, connectionTimeoutMillis: 15000, statement_timeout: 15000 });
const directory = path.join(root, 'test-results/recovery');
fs.mkdirSync(directory, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const report = { targetFingerprint: expectedTarget, mode: apply ? 'apply' : 'preflight', startedAt: new Date().toISOString(), sourceSqlSha256: manifest.sqlSha256 };
let wrote = false;
try {
  await db.connect(); await runtime.connect();
  for (const client of [db, runtime]) {
    await client.query('BEGIN READ ONLY');
    const identity = (await client.query('SELECT current_database() AS database,current_schema() AS schema')).rows[0];
    if (identity.database !== decodeURIComponent(urls[0].pathname.slice(1)) || identity.schema !== 'public') throw new Error('Connected database identity mismatch');
    for (const table of targets) if (Number((await client.query('SELECT count(*) FROM public.' + ident(table))).rows[0].count) !== 0) throw new Error('Catalogue target is not empty: ' + table);
    const categories = (await client.query('SELECT id,slug,name,"parentId" FROM public."Category" ORDER BY slug')).rows;
    if (JSON.stringify(categories) !== JSON.stringify([...manifest.categories].sort((a,b) => a.slug.localeCompare(b.slug)))) throw new Error('Category definitions differ');
    await client.query('ROLLBACK');
  }
  await runtime.end();
  const columns = (await db.query("SELECT table_name,column_name FROM information_schema.columns WHERE table_schema='public'")).rows;
  for (const [table, expected] of Object.entries(manifest.fingerprints)) for (const column of expected.columns) if (!columns.some(c => c.table_name === table && c.column_name === column)) throw new Error('Live schema differs');
  const indexes = (await db.query("SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='ProductCategory'")).rows;
  if (!indexes.some(x => /CREATE UNIQUE INDEX/.test(x.indexdef) && /\("productId"\)$/.test(x.indexdef))) throw new Error('Single-category constraint missing');
  const migrations = (await db.query('SELECT migration_name FROM public.qleaves_schema_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name')).rows.map(x => x.migration_name);
  const expectedMigrations = fs.readdirSync(path.join(root, 'apps/api/database/postgresql/migrations'), { withFileTypes: true }).filter(x => x.isDirectory()).map(x => x.name).sort();
  if (JSON.stringify(migrations) !== JSON.stringify(expectedMigrations)) throw new Error('Migration history differs; no migration will be run');
  report.migrations = migrations;
  if (apply) {
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const tables = {};
    for (const { table_name: table } of (await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name")).rows) {
      const data = (await db.query(`SELECT coalesce(jsonb_agg(t),'[]'::jsonb) AS data FROM public.${ident(table)} t`)).rows[0].data;
      const fingerprint = (await db.query(`SELECT md5(coalesce(string_agg(t::text,'|' ORDER BY t::text),'')) AS hash FROM public.${ident(table)} t`)).rows[0].hash;
      tables[table] = { rows: data.length, fingerprint, data };
    }
    await db.query('COMMIT');
    const backup = path.join(directory, 'before-import-' + stamp + '.json.gz');
    fs.writeFileSync(backup, gzipSync(JSON.stringify({ format: 'qleaves-backup-1', createdAt: new Date().toISOString(), source: expectedTarget, tables })), { flag: 'wx' });
    const bytes = fs.readFileSync(backup);
    const checked = JSON.parse(gunzipSync(bytes));
    for (const [table, value] of Object.entries(tables)) if (checked.tables[table].rows !== value.rows || checked.tables[table].data.length !== value.rows || JSON.stringify(checked.tables[table].data) !== JSON.stringify(value.data)) throw new Error('Fresh backup verification failed');
    report.backup = { file: path.relative(root, backup), bytes: bytes.length, sha256: hash(bytes), counts: Object.fromEntries(Object.entries(tables).map(([k,v]) => [k,v.rows])) };
    for (const table of targets) if (tables[table].rows !== 0) throw new Error('Catalogue changed during backup');
    // Lock protected non-catalogue data and verify it inside the same transaction.
    // RateLimitBucket can legitimately change as the public site receives requests.
    const executed = buildExecutionSql(sql, tables);
    const exactFile = path.join(directory, 'executed-' + stamp + '.sql');
    fs.writeFileSync(exactFile, executed, { flag: 'wx' });
    report.executedSql = { file: path.relative(root, exactFile), sha256: hash(executed) };
    await db.query(executed);
    wrote = true;
    report.committedAt = new Date().toISOString();
    report.counts = {};
    for (const table of [...targets, 'Category', 'Order', 'OrderItem', 'AdminUser', 'StoreSettings']) report.counts[table] = Number((await db.query('SELECT count(*) FROM public.' + ident(table))).rows[0].count);
    report.publication = (await db.query('SELECT published,count(*)::int AS count FROM public."Product" GROUP BY published ORDER BY published')).rows;
    report.unassigned = Number((await db.query('SELECT count(*) FROM public."Product" p LEFT JOIN public."ProductCategory" c ON c."productId"=p.id WHERE c."productId" IS NULL')).rows[0].count);
    report.ownerPriority = Number((await db.query('SELECT count(*) FROM public."ProductCategory" WHERE "ownerPriority"')).rows[0].count);
    report.zeroInventory = Number((await db.query('SELECT count(*) FROM public."Inventory" WHERE quantity=0')).rows[0].count);
  }
  report.result = apply ? 'committed and verified' : 'preflight passed; no writes';
} catch (error) {
  await db.query('ROLLBACK').catch(() => {});
  report.result = wrote ? 'committed; post-check requires attention' : 'stopped without import';
  // Never print database error detail, connection strings or insert payloads.
  report.error = error.code || (error.constructor.name === 'Error' ? error.message : error.name);
  process.exitCode = 1;
} finally {
  await runtime.end().catch(() => {}); await db.end().catch(() => {});
  fs.writeFileSync(path.join(directory, 'execution-' + stamp + '.json'), JSON.stringify(report, null, 2), { flag: 'wx' });
  console.log(JSON.stringify(report));
}
