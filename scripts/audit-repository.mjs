// Read-only path audit; no credentials, file contents, database or network access.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

export function isPrivateArtifact(path) {
  const parts = path.replaceAll("\\", "/").split("/");
  return parts.some(part => {
    const name = part.toLowerCase();
    if (/^\.env(?:\.|$)/.test(name)) return !/^\.env(?:\.[a-z0-9_-]+)*\.example$/.test(name);
    return /^(?:qleaves-local-.+|qleaves-live-.*\.json\.gz|qleaves-pre-migration-.*\.json\.gz|local-copy\.json|qleaves-production-restore|qleaves-pre-c2-.*|qleaves-post-c2-.*|storage-before-c2|qleaves-private-backups|qleaves-current-local-.*\.zip|qleaves-products-report\.json|qleaves-recovery-audit\.csv|recovered-products\.csv|recovery-media-inventory\.json|audit_.*\.txt|qleaves-.*(?:verification|final-check|audit)\.txt)$/.test(name)
      || /\.(?:db|sqlite|sqlite3)(?:-wal|-shm|-journal)?$/.test(name)
      || /\.(?:dump|pem|p12|pfx|key|crt|cer)$/.test(name);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const paths = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }).split("\0").filter(Boolean);
  const unique = [...new Set(paths)];
  const findings = unique.filter(isPrivateArtifact);
  console.log(`Repository path audit: ${unique.length} tracked or nonignored paths inspected; ${findings.length} suspected private artifacts.`);
  for (const path of findings) console.error(`Review private path: ${JSON.stringify(path)}`);
  if (findings.length) process.exitCode = 1;
  else console.log("PASS: no matching private artifact paths. This is not a secret-content or Git-history scan.");
}
