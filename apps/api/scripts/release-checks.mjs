import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export function expectedMigrations(directory) {
  return new Map(readdirSync(directory, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort().map(name => {
    const text = readFileSync(join(directory, name, "migration.sql"), "utf8");
    const lf = text.replace(/\r\n/g, "\n");
    return [name, new Set([text, lf, lf.replace(/\n/g, "\r\n")].map(sql => createHash("sha256").update(sql).digest("hex")))];
  }));
}

export function migrationProblems(expected, history) {
  const problems = [];
  const applied = new Set();
  for (const row of history) {
    if (row.rolled_back_at) continue;
    const name = row.migration_name;
    if (!expected.has(name)) { problems.push("Unexpected active migration in database"); continue; }
    if (applied.has(name) || !row.finished_at) { problems.push(`Incomplete or duplicate migration: ${name}`); continue; }
    applied.add(name);
    if (!expected.get(name).has(row.checksum)) problems.push(`Migration checksum differs: ${name}`);
  }
  for (const name of expected.keys()) if (!applied.has(name)) problems.push(`Pending migration: ${name}`);
  return problems;
}

export function accessProblems(tables, rows) {
  if (!tables.length) return ["No application tables found"];
  const problems = [];
  for (const table of tables) {
    for (const role of ["anon", "authenticated"]) {
      const matches = rows.filter(row => row.table_name === table && row.role_name === role);
      const row = matches[0];
      if (matches.length !== 1 || !row.rls || row.forced || row.table_access || row.column_access) problems.push(`Application access not hardened: ${table}/${role}`);
    }
  }
  return problems;
}
