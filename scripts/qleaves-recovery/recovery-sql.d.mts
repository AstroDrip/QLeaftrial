export function buildExecutionSql(
  sql: string,
  tables: Record<string, { fingerprint: string }>,
): string;
