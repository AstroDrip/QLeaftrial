/** Database selection must never enable network storage. Production keeps the current Supabase contract. */
export type StorageMode = "local" | "mock" | "supabase";
export function storageMode(env: NodeJS.ProcessEnv = process.env): StorageMode {
  const mode = env.QLEAVES_STORAGE_MODE || (env.NODE_ENV === "production" ? "supabase" : "local");
  if (mode !== "local" && mode !== "mock" && mode !== "supabase") throw new Error("Invalid QLEAVES_STORAGE_MODE");
  if (env.NODE_ENV === "production" && mode !== "supabase") throw new Error("Production requires Supabase Storage");
  if (env.NODE_ENV === "test" && mode === "supabase") throw new Error("Tests cannot use live Supabase Storage");
  return mode;
}

/** A mock may simulate signed uploads but cannot point at a real project. */
export function validateStorageEndpoint(baseUrl: string, env: NodeJS.ProcessEnv = process.env): void {
  const mode = storageMode(env);
  if (mode === "local") throw new Error("Network Storage is disabled in local mode");
  let url: URL;
  try { url = new URL(baseUrl); } catch { throw new Error("Invalid Storage endpoint"); }
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("Invalid Storage endpoint");
  if (mode === "mock") {
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    const fixture = env.NODE_ENV === "test" && url.origin === "https://example.supabase.co";
    if (!(local && ["http:", "https:"].includes(url.protocol)) && !fixture) throw new Error("Mock Storage requires a fixture endpoint");
  } else if (url.protocol !== "https:") throw new Error("Supabase Storage requires HTTPS");
}

/** Mock mode exercises the production protocol; local mode retains inline development images. */
export function usesNetworkStorage(): boolean { return storageMode() !== "local"; }
