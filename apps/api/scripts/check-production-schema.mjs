// Keep the existing operator command and exit contract; the implementation is now direct PostgreSQL.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const script = fileURLToPath(new URL("./check-production-schema.ts", import.meta.url));
const result = spawnSync(process.execPath, ["--import", "tsx", script], { stdio: "inherit", env: process.env });
process.exitCode = result.error ? 1 : (result.status ?? 1);
