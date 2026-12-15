import { getPool } from '../src/lib/pg-pool.js';
import { assertDisposable } from './sql-migrations.js';
import type { QueryExecutor } from '../src/lib/pg-transaction.js';

/** Seed/import/reset functions may only write to a verified disposable cluster. */
export async function assertFixtureTarget(db: QueryExecutor = getPool()) {
  const url = new URL(process.env.DATABASE_URL ?? 'invalid:');
  const database = url.pathname.slice(1);
  const dataDirectory = process.env.QLEAVES_DISPOSABLE_DATA_DIR;
  if (!['127.0.0.1','localhost','[::1]'].includes(url.hostname) || !/^qleaves_(test|dev|e2e)$/.test(database) || !dataDirectory || process.env.NODE_ENV === 'production') throw new Error('Verified disposable fixture database required');
  await assertDisposable(db,{database,port:Number(url.port),dataDirectory});
}
