import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const yaml = readFileSync(new URL("../render.yaml", import.meta.url), "utf8");

test("Render automatically deploys both services on commits", () => {
  assert.equal(
    (yaml.match(/autoDeployTrigger: "commit"/g) ?? []).length,
    2
  );

  assert.doesNotMatch(yaml, /autoDeployTrigger:\s*"off"/);

  assert.match(yaml, /name: qleaves-staging-web[\s\S]*?runtime: static/);
  assert.match(
    yaml,
    /name: qleaves-staging-api[\s\S]*?region: singapore[\s\S]*?plan: 0\.5c-512mb/
  );

  assert.doesNotMatch(yaml.split("routes:")[0], /domains:/);
  assert.match(yaml, /name: X-Robots-Tag\s+value: noindex, nofollow/);

  assert.doesNotMatch(
    yaml,
    /QLEAVES_STAGING_PROJECT_REF|QLEAVES_LIVE_PROJECT_REF/
  );

  assert.doesNotMatch(yaml, /QLEAVES_WORKER_URL|CRON_SECRET/);
  assert.doesNotMatch(yaml, /value: https:\/\/qleaves\.qa/);
});