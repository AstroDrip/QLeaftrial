// Explicitly labelled QA content for the disposable e2e database only. Never import into production.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "../generated/sqlite/index.js";

const file = fileURLToPath(new URL("../prisma/e2e.db", import.meta.url));
if (!existsSync(file)) throw new Error("Start scripts/e2e-server.ts first");
const db = new PrismaClient({ datasourceUrl: `file:${file.replaceAll("\\", "/")}` });
const source = `data:image/webp;base64,${readFileSync(new URL("../../web/public/media/categories/tabletop-plants-640.webp", import.meta.url)).toString("base64")}`;
try {
  for (let index = 1; index <= 5; index++) {
    const id = `qa-release1-${index}`;
    const data = {
      slug: id, title: `QA layout fixture ${index}`, excerpt: "Temporary editorial layout sample. This is test content, not a published QLeaves story.",
      author: "QA fixture", topic: "Layout preview", language: "en", published: true, publishedAt: new Date(),
      content: JSON.stringify([{ type: "heading", text: "Formatting preview" }, { type: "paragraph", text: "Temporary **bold** and *italic* content for visual inspection." }, { type: "list", text: "First fixture line\nSecond fixture line" }, { type: "image", imageId: `${id}-image`, text: "Existing category photograph, used only for local QA." }]),
    };
    await db.blogArticle.upsert({ where: { id }, create: { id, ...data }, update: data });
    await db.blogImage.upsert({ where: { id: `${id}-image` }, create: { id: `${id}-image`, articleId: id, source, mimeType: "image/webp", alt: "QA category image" }, update: {} });
    await db.blogArticle.update({ where: { id }, data: { coverId: `${id}-image` } });
  }
  console.log("Five labelled blog fixtures are ready in e2e.db only.");
} finally { await db.$disconnect(); }
