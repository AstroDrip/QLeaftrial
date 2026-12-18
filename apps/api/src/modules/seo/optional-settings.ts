import type { PoolClient } from "pg";
import { getPool } from "../../lib/pg-pool.js";

/** Bound both pool acquisition and the query without changing a shared session. */
export async function optionalOrderingSetting(deadlineMs = 4000): Promise<{ orderingEnabled: boolean } | null> {
  let client: PoolClient | undefined;
  let expired = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const work = (async () => {
    const connection = await getPool().connect();
    if (expired) { connection.release(); return null; }
    client = connection;
    try {
      const result = await connection.query<{ orderingEnabled: boolean }>(
        'SELECT "orderingEnabled" FROM public."StoreSettings" WHERE "id"=$1', ["storefront"],
      );
      return result.rows[0] ?? null;
    } finally {
      if (client === connection) { client = undefined; connection.release(); }
    }
  })().catch(() => null);
  const timeout = new Promise<null>(resolve => {
    timer = setTimeout(() => {
      expired = true;
      if (client) { const connection = client; client = undefined; connection.release(true); }
      resolve(null);
    }, deadlineMs);
  });
  try { return await Promise.race([work, timeout]); }
  finally { clearTimeout(timer); }
}
