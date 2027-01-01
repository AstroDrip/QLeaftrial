import { rows } from "../../lib/db-query.js";
import type { QueryExecutor } from "../../lib/pg-transaction.js";
// Orders that must be kept for a reason their current columns do not show.
// Completed (and other non-declined) orders: any past paid event, even after a correction (canonical JSON from auditRow).
// Declined orders: a mistaken "paid" that was undone does not count; money still held is checked on the order itself.
// They are kept only while a Google Sheet update is unfinished, because deleting the order would drop that job and
// could leave its row in the sheet.
export async function financiallyProtectedIds(ids:string[],tx?:QueryExecutor):Promise<Set<string>> {
  if(!ids.length)return new Set();
  const entries=await rows<{orderId:string}>(`SELECT o."id" AS "orderId" FROM public."Order" o WHERE o."id"=ANY($1::text[]) AND CASE WHEN o."status"='CANCELLED'
    THEN o."sheetSyncError" IS NOT NULL OR EXISTS(SELECT 1 FROM public."NotificationOutbox" n WHERE n."orderId"=o."id" AND n."eventType"='SHEET_SYNC' AND n."status"<>'SENT' AND (n."status"<>'DISABLED' OR o."sheetSyncedAt" IS NOT NULL))
    ELSE EXISTS(SELECT 1 FROM public."AdminAuditLog" a WHERE a."orderId"=o."id" AND a."action"='order.payment' AND (strpos(a."detail",$2)>0 OR strpos(a."detail",$3)>0)) END`,[ids,'"to":"PAID"','"from":"PAID"'],tx);
  return new Set(entries.map(row=>row.orderId));
}
