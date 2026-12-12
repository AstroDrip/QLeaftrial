import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createApp } from "../apps/api/src/app.js";
import { createPageMetadataRouter } from "../apps/api/src/modules/seo/page-metadata.js";

let builtShell: Promise<string> | undefined;
function loadShell() {
  if (!builtShell) builtShell = readFile(resolve(process.cwd(), "apps/web/dist/index.html"), "utf8").catch(error => { builtShell = undefined; throw error; });
  return builtShell;
}
const app = createApp({ beforeRoutes: application => application.use(createPageMetadataRouter(loadShell)) });

export { app };
export default app;
