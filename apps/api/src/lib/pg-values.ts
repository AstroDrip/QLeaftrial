/** PostgreSQL timestamp without time zone columns in QLeaves represent UTC. */
export function utcTimestamp(value: Date): string {
  if (!Number.isFinite(value.getTime())) throw new RangeError("Invalid database timestamp");
  return value.toISOString().slice(0, -1);
}

/** The application stores finite AD timestamps, with at most microsecond precision. */
export function parseUtcTimestamp(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{1,6})?$/.test(value)) throw new RangeError("Unsupported database timestamp");
  const date = new Date(value.replace(" ", "T") + "Z");
  if (!Number.isFinite(date.getTime())) throw new RangeError("Invalid database timestamp");
  return date;
}

/** Never silently lose integer precision on COUNT/SUM or integer monetary values. */
export function safeDbInteger(value: string | number | bigint): number {
  if (typeof value === "string" && !/^-?\d+$/.test(value)) throw new RangeError("Invalid database integer");
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new RangeError("Database integer outside safe range");
  return result;
}
