import { pathToFileURL } from "node:url";
import { assertCatalogueBootstrapParity } from "./verify-render-build-artifacts.mjs";

function fail(message) { throw new Error(message); }

export async function verifyStaticCatalogue(origin, bootstrap, fetchImplementation = globalThis.fetch) {
  if (typeof fetchImplementation !== "function") fail("A Fetch implementation is required to verify the static catalogue");
  let response;
  try {
    response = await fetchImplementation(new URL("/catalogue/catalogue.json", origin), {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    fail("Request to /catalogue/catalogue.json failed");
  }
  if (!response.ok) fail(`/catalogue/catalogue.json returned HTTP ${response.status}`);
  const contentType = response.headers?.get?.("content-type") ?? "";
  if (!/\bapplication\/json\b/i.test(contentType)) {
    fail("/catalogue/catalogue.json did not return an application/json content type");
  }
  const cacheControl = response.headers?.get?.("cache-control") ?? "";
  if (!/\bpublic\b/i.test(cacheControl) || !/\bmax-age=60\b/i.test(cacheControl) || !/\bstale-while-revalidate=86400\b/i.test(cacheControl)) {
    fail("/catalogue/catalogue.json is missing the expected public 60-second stale-while-revalidate cache policy");
  }
  let catalogue;
  try { catalogue = await response.json(); }
  catch { fail("/catalogue/catalogue.json did not contain valid JSON"); }
  return assertCatalogueBootstrapParity(catalogue, bootstrap);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.error("This module is a helper for verify-render-static-build-parity.mjs and is not a standalone command.");
  process.exitCode = 2;
}
