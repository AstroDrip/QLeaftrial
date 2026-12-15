// Explicitly labelled QA content for the disposable e2e database only. Never import into production.
import { readFileSync } from "node:fs";
import type pg from "pg";
import { assertDisposable,type DisposableIdentity } from "./sql-migrations.js";
import { execute } from "../src/lib/db-query.js";
import { pathToFileURL } from "node:url";

export async function addReleasePreviewFixtures(db: pg.Client,identity:DisposableIdentity) {
if(identity.database!=="qleaves_e2e"||identity.port!==54369)throw new Error("Browser fixture cluster required");
await assertDisposable(db,identity);
const source = `data:image/webp;base64,${readFileSync(new URL("../../web/public/media/categories/tabletop-plants-640.webp", import.meta.url)).toString("base64")}`;
await db.query("BEGIN");
try {
  for (let index = 1; index <= 5; index++) {
    const id = `qa-release1-${index}`;
    const data = {
      slug: id, title: `QA layout fixture ${index}`, excerpt: "Temporary editorial layout sample. This is test content, not a published QLeaves story.",
      author: "QA fixture", topic: "Layout preview", language: "en", published: true, publishedAt: new Date(),
      content: JSON.stringify([{ type: "heading", text: "Formatting preview" }, { type: "paragraph", text: "Temporary **bold** and *italic* content for visual inspection." }, { type: "list", text: "First fixture line\nSecond fixture line" }, { type: "image", imageId: `${id}-image`, text: "Existing category photograph, used only for local QA." }]),
    };
    await execute('INSERT INTO public."BlogArticle" ("id","slug","title","excerpt","author","topic","language","published","publishedAt","content","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[id,data.slug,data.title,data.excerpt,data.author,data.topic,data.language,data.published,data.publishedAt,data.content,new Date()],db);
    await execute('INSERT INTO public."BlogImage" ("id","articleId","source","mimeType","alt") VALUES ($1,$2,$3,$4,$5)',[`${id}-image`,id,source,"image/webp","QA category image"],db);
    await execute('UPDATE public."BlogArticle" SET "coverId"=$1,"updatedAt"=$2 WHERE "id"=$3',[`${id}-image`,new Date(),id],db);
  }
  await db.query("COMMIT");
  console.log("Five labelled blog fixtures are ready in the disposable browser database only.");
} catch(error) { await db.query("ROLLBACK").catch(()=>undefined); throw error; }
}
if(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.error("Start scripts/e2e-server.ts with --release1-preview to include the five labelled QA articles.");
  process.exitCode=1;
}
