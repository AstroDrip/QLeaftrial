// Read-only structural comparison against the CURRENT Prisma datamodel.
// No credentials in command arguments and no historical baseline instructions.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

if (!process.env.DIRECT_URL?.trim()) {
  console.error("Set DIRECT_URL to the confirmed session/direct PostgreSQL connection first.");
  process.exit(1);
}
const wrapper = fileURLToPath(new URL("./prisma.mjs", import.meta.url));
const schema = fileURLToPath(new URL("../prisma/postgresql/schema.prisma", import.meta.url));
const result = spawnSync(process.execPath, [wrapper, "migrate", "diff", "--from-schema-datasource", schema, "--to-schema-datamodel", schema, "--script", "--exit-code"], {
  encoding: "utf8",
  env: { ...process.env, DATABASE_URL: process.env.DIRECT_URL },
});
if (result.status !== 0 && result.status !== 2) {
  console.error("Schema comparison failed. Verify database target, CA and Prisma configuration locally; no changes made.");
  process.exit(1);
}
console.log(result.stdout.trim() || "(no differences)");
if (result.status === 2) {
  console.log("RESULT: structural differences found (exit 2). Before release compare with the reviewed pending migration; after release expect no differences. Do not baseline or apply generated SQL.");
  process.exitCode = 2;
} else console.log("RESULT: current Prisma structural model matches. Policies, grants, custom SQL objects and Storage require separate inspection.");
