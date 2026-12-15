import type pg from "pg";

// Structural facts only; RLS, grants, functions, Storage and provider-specific objects remain separate release checks.
const queries = {
  tables: `SELECT c.relname AS name,c.relkind AS kind,c.relpersistence AS persistence FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f')`,
  columns: `SELECT c.relname AS table_name,a.attname AS name, row_number() OVER (PARTITION BY c.oid ORDER BY a.attnum)::integer AS position,format_type(a.atttypid,a.atttypmod) AS type,a.attnotnull AS not_null,a.attidentity AS identity,a.attgenerated AS generated,pg_get_expr(d.adbin,d.adrelid) AS default_value,co.collname AS collation FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum LEFT JOIN pg_collation co ON co.oid=a.attcollation WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f') AND a.attnum>0 AND NOT a.attisdropped`,
  enums: `SELECT t.typname AS name, array_agg(e.enumlabel::text ORDER BY e.enumsortorder) AS labels FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace JOIN pg_enum e ON e.enumtypid=t.oid WHERE n.nspname='public' GROUP BY t.typname`,
  constraints: `SELECT c.relname AS table_name,k.conname AS name,k.contype AS kind,pg_get_constraintdef(k.oid) AS definition,k.condeferrable AS deferrable,k.condeferred AS deferred,k.convalidated AS validated FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'`,
  indexes: `SELECT c.relname AS table_name,ic.relname AS name,pg_get_indexdef(i.indexrelid) AS definition,i.indisvalid AS valid,i.indisready AS ready,i.indisunique AS is_unique,i.indisprimary AS is_primary FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid JOIN pg_class ic ON ic.oid=i.indexrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'`,
  sequences: `SELECT c.relname AS name,format_type(s.seqtypid,NULL) AS type,s.seqstart::text AS start,s.seqincrement::text AS increment,s.seqmax::text AS maximum,s.seqmin::text AS minimum,s.seqcache::text AS cache,s.seqcycle AS cycle FROM pg_sequence s JOIN pg_class c ON c.oid=s.seqrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'`,
} as const;
export type SchemaManifest = Record<keyof typeof queries, string[]>;

/** The caller owns a dedicated connected client, with no open transaction. */
export async function readSchemaManifest(client: pg.Client): Promise<SchemaManifest> {
  const result = {} as SchemaManifest;
  await client.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    await client.query("SET LOCAL search_path TO pg_catalog");
    await client.query("SET LOCAL statement_timeout TO '30s'");
    for (const key of Object.keys(queries) as Array<keyof typeof queries>) {
      const { rows } = await client.query(queries[key]);
      result[key] = rows.map(row => JSON.stringify(row)).sort();
    }
    await client.query("COMMIT");
    return result;
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
}

export function schemaDifferences(expected: SchemaManifest, actual: SchemaManifest): string[] {
  const problems: string[] = [];
  for (const key of Object.keys(queries) as Array<keyof typeof queries>) {
    const want = new Set(expected[key]); const have = new Set(actual[key]);
    for (const row of want) if (!have.has(row)) problems.push(`Missing or changed ${key}: ${row}`);
    for (const row of have) if (!want.has(row)) problems.push(`Unexpected or changed ${key}: ${row}`);
  }
  return problems;
}
