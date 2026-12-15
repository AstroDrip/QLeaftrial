// Read-only status: preserve the historical ledger and verify the ordered prefix without invoking Prisma.
import pg from "pg";
import { pathToFileURL } from "node:url";
import { schemaCheckConnection } from "./check-production-schema.js";
import { appliedPrefix, readMigrationHistory, readSqlMigrations } from "./sql-migrations.js";

export async function migrationStatus(db: pg.Client) {
  const migrations = readSqlMigrations();
  await db.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    const history = await readMigrationHistory(db);
    if (!history) throw new Error("Migration history missing");
    const count = appliedPrefix(migrations,history);
    const result={applied:count,total:migrations.length,pending:migrations.slice(count).map(m=>m.name)};
    await db.query("COMMIT");
    return result;
  } catch(error) { await db.query("ROLLBACK").catch(()=>undefined); throw error; }
}
async function main(){
  const raw=process.env.DIRECT_URL?.trim();
  if(!raw)throw new Error("Set DIRECT_URL explicitly");
  const db=new pg.Client({...schemaCheckConnection(raw),connectionTimeoutMillis:15000,statement_timeout:30000});
  try { await db.connect(); const status=await migrationStatus(db); console.log(JSON.stringify(status,null,2)); if(status.pending.length)process.exitCode=1; }
  finally{await db.end();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try { await main(); } catch { console.error("Migration status could not be verified. No database writes made."); process.exitCode=1; }
}
