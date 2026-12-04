const configuredUrl = process.env.QLEAVES_WORKER_URL;
const secret = process.env.CRON_SECRET?.trim();
if (!configuredUrl || !secret || secret.length < 16) throw new Error("Worker URL and CRON_SECRET are required");
const url = new URL("/api/v1/internal/worker", configuredUrl);
if (url.protocol !== "https:" || url.username || url.password) throw new Error("Worker URL must use HTTPS");
if (process.argv.includes("--cleanup")) url.searchParams.set("cleanup", "only");
const response = await fetch(url, {
  headers: { Authorization: `Bearer ${secret}` },
  signal: AbortSignal.timeout(60_000),
  redirect: "error",
});
if (!response.ok) throw new Error(`Scheduled worker returned HTTP ${response.status}`);
const result = await response.json();
if (result.storage?.error) throw new Error("Scheduled storage cleanup failed");
console.log("Scheduled worker finished");
