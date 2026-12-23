import { randomUUID } from "node:crypto";
import { rows, execute } from "../../lib/db-query.js";
import type { QueryExecutor } from "../../lib/pg-transaction.js";

// Who is acting. Taken from the admin session, never from the request body.
export type Actor = { id: string | null; name: string };

export type AuditAction = "order.status" | "order.payment" | "order.deliveryFee" | "order.price" | "order.edit" | "order.delete" | "order.archive" | "order.unarchive";

export function actorFrom(locals: Record<string, unknown>): Actor {
  const admin = locals.admin as { id?: unknown; name?: unknown } | undefined;
  return {
    id: typeof admin?.id === "string" ? admin.id : null,
    name: typeof admin?.name === "string" && admin.name ? admin.name : "Admin",
  };
}

/** The row to create inside the same transaction as the change it describes, so neither exists without the other. */
export function auditRow(actor: Actor, action: AuditAction, order: { id: string; orderNumber: string }, detail: unknown) {
  return {
    adminUserId: actor.id,
    adminName: actor.name,
    action,
    orderId: order.id,
    orderNumber: order.orderNumber,
    detail: JSON.stringify(detail),
  };
}

/** Non-order changes share the existing audit table; never put contact details or secrets in detail. */
export function managementAuditRow(actor: Actor, action: "product.create" | "product.update" | "product.delete" | "store.settings", detail: unknown) {
  return { adminUserId: actor.id, adminName: actor.name, action, detail: JSON.stringify(detail) };
}

const MAX_ROWS = 200;

export async function listAudit(filter: { orderNumber?: string; limit?: number }) {
  const entries = await rows<{id: string; adminName: string; action: string; orderNumber: string | null; detail: string; createdAt: Date}>(`SELECT "id","adminName","action","orderNumber","detail","createdAt" FROM public."AdminAuditLog" WHERE ($1::text IS NULL OR "orderNumber"=$1) ORDER BY "createdAt" ASC,"id" ASC LIMIT $2`, [filter.orderNumber ?? null, Math.min(Math.max(filter.limit ?? 100, 1), MAX_ROWS)]);
  return entries.map((row) => {
    let detail: unknown = null;
    try { detail = JSON.parse(row.detail); } catch { /* an unreadable detail is shown as empty, never as an error */ }
    return { ...row, detail };
  });
}

export async function insertAudit(tx: QueryExecutor, data: ReturnType<typeof auditRow> | ReturnType<typeof managementAuditRow>) {
  await execute('INSERT INTO public."AdminAuditLog" ("id","adminUserId","adminName","action","orderId","orderNumber","detail") VALUES ($1,$2,$3,$4,$5,$6,$7)', [randomUUID(), data.adminUserId, data.adminName, data.action, "orderId" in data ? data.orderId : null, "orderNumber" in data ? data.orderNumber : null, data.detail], tx);
}
