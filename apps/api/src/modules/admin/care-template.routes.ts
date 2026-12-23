import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { execute, first, rows, type DbValue } from "../../lib/db-query.js";
import { ApiError } from "../../middleware/error-handler.js";
import { requireAdmin } from "../auth/auth.middleware.js";

// Saved plant-care text the admin copies into products. Field names and limits are the product's own.
const text = (maximum: number) => z.string().trim().min(2).max(maximum).nullable().optional();
const careShape = {
  light: text(160), lightAr: text(160),
  watering: text(250), wateringAr: text(250),
  humidity: text(200), humidityAr: text(200),
  soil: text(200), soilAr: text(200),
  temperature: text(200), temperatureAr: text(200),
  careLevel: z.enum(["easy", "moderate", "demanding"]).nullable().optional(),
  handlingNote: text(300), handlingNoteAr: text(300),
};
const careFields = Object.keys(careShape) as Array<keyof typeof careShape>;
const templateSchema = z.object({ name: z.string().trim().min(2).max(80), ...careShape }).strict()
  .refine((value) => careFields.some((field) => value[field]), "Fill in at least one care field");

const columns = ["id", "name", ...careFields].map((column) => `"${column}"`).join(",");

function parse(body: unknown): DbValue[] {
  const parsed = templateSchema.safeParse(body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid care template");
  return [parsed.data.name, ...careFields.map((field) => parsed.data[field] ?? null)];
}

/** Runs a write, turning a repeated name into a clear message. */
async function saving<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if ((error as { code?: unknown })?.code === "23505") throw new ApiError(409, "CARE_TEMPLATE_NAME_TAKEN", "A template with this name already exists");
    throw error;
  }
}

const notFound = () => new ApiError(404, "CARE_TEMPLATE_NOT_FOUND", "Care template not found");

export const careTemplateRouter = Router();
careTemplateRouter.use("/admin/care-templates", requireAdmin, (_request, response, next) => {
  response.setHeader("Cache-Control", "no-store");
  next();
});

careTemplateRouter.get("/admin/care-templates", async (_request, response) => {
  response.json({ items: await rows(`SELECT ${columns} FROM public."CareTemplate" ORDER BY lower("name")`) });
});

careTemplateRouter.post("/admin/care-templates", async (request, response) => {
  const values: DbValue[] = [randomUUID(), ...parse(request.body), new Date()];
  const created = await saving(() => first(
    `INSERT INTO public."CareTemplate" (${columns},"updatedAt") VALUES (${values.map((_, index) => `$${index + 1}`).join(",")}) RETURNING ${columns}`, values));
  response.status(201).json(created);
});

careTemplateRouter.put("/admin/care-templates/:id", async (request, response) => {
  const values: DbValue[] = [...parse(request.body), new Date(), String(request.params.id)];
  const sets = ["name", ...careFields, "updatedAt"].map((column, index) => `"${column}"=$${index + 1}`).join(",");
  const updated = await saving(() => first(`UPDATE public."CareTemplate" SET ${sets} WHERE "id"=$${values.length} RETURNING ${columns}`, values));
  if (!updated) throw notFound();
  response.json(updated);
});

careTemplateRouter.delete("/admin/care-templates/:id", async (request, response) => {
  if (await execute('DELETE FROM public."CareTemplate" WHERE "id"=$1', [String(request.params.id)]) !== 1) throw notFound();
  response.status(204).end();
});
