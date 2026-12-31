import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const yaml = readFileSync(new URL("../render.yaml", import.meta.url), "utf8");
test("Render remains two manually deployed staging services with no production custom domain or worker", () => {
  assert.equal((yaml.match(/autoDeployTrigger: "off"/g) ?? []).length, 2);
  assert.match(yaml, /name: qleaves-staging-web[\s\S]*?runtime: static/);
  assert.match(yaml, /name: qleaves-staging-api[\s\S]*?region: singapore[\s\S]*?plan: 0\.5c-512mb/);
  assert.doesNotMatch(yaml.split("routes:")[0], /domains:/);
  assert.match(yaml, /name: X-Robots-Tag\s+value: noindex, nofollow/);
  assert.match(yaml, /QLEAVES_STAGING_PROJECT_REF/);
  assert.match(yaml, /QLEAVES_LIVE_PROJECT_REF/);
  assert.doesNotMatch(yaml, /QLEAVES_WORKER_URL|CRON_SECRET/);
  assert.doesNotMatch(yaml, /value: https:\/\/qleaves\.qa/);
});
