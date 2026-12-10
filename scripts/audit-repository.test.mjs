import { test } from "node:test";
import assert from "node:assert/strict";
import { isPrivateArtifact } from "./audit-repository.mjs";

test("flags secrets, snapshots and database sidecars on Windows and Unix", () => {
  for (const path of [".env", "apps/api/.env.local", "apps\\api\\.env.production", "local-copy.json", "qleaves-local-abc/PG_VERSION", "qleaves-live-2026.json.gz", "qleaves-pre-migration-1.json.gz", "test.db-wal", "a.sqlite3-shm", "key.pem", "qleaves-pre-c2-schema-2026.sql", "qleaves-post-c2-1.json.gz", "storage-before-c2/product-images/a.webp", "qleaves-c2-verification.txt", "AUDIT_GIT_STATUS.txt", "qleaves-products-report.json", "qleaves-production-restore/Product.csv"]) assert.equal(isPrivateArtifact(path), true, path);
});
test("retains examples, historical SQL, manifests and production assets", () => {
  for (const path of [".env.example", "apps/api/.env.production.example", "scripts/qleaves-recovery/qleaves-production-restore.sql", "scripts/qleaves-recovery/restore-manifest.json", "apps/web/public/media/plants/alocasia-red-secret-640.webp", "PROJECT_RECORD.md"]) assert.equal(isPrivateArtifact(path), false, path);
});
