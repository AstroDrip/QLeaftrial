/** Preserve unrelated records inside the same transaction as the catalogue inserts. */
export function buildExecutionSql(sql, tables) {
  const targets = ['Product', 'ProductMedia', 'Inventory', 'ProductCategory'];
  const protectedTables = Object.keys(tables).filter(table => !targets.includes(table) && table !== 'RateLimitBucket');
  for (const table of protectedTables) if (!/^[A-Za-z_]+$/.test(table) || !/^[a-f0-9]{32}$/.test(tables[table].fingerprint)) throw new Error('Unexpected protected table metadata');
  const locks = protectedTables.map(table => `LOCK TABLE public."${table}" IN SHARE MODE;`).join('\n');
  const assertions = protectedTables.map(table => `IF (SELECT md5(coalesce(string_agg(t::text,'|' ORDER BY t::text),'')) FROM public."${table}" t) <> '${tables[table].fingerprint}' THEN RAISE EXCEPTION 'Protected table changed: ${table}'; END IF;`).join('\n');
  const marker = 'SET LOCAL standard_conforming_strings = on;';
  if (!sql.includes(marker) || !/COMMIT;\s*$/.test(sql)) throw new Error('Unexpected restore transaction structure');
  return sql.replace(marker, marker + '\n' + locks).replace(/COMMIT;\s*$/, 'DO $protected$ BEGIN\n' + assertions + '\nEND $protected$;\nCOMMIT;\n');
}
