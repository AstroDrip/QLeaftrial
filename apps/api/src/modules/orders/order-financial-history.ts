import { rows } from "../../lib/db-query.js";
import type { QueryExecutor } from "../../lib/pg-transaction.js";
// Canonical JSON written by auditRow. A past paid event protects an order even after a correction.
export async function financiallyProtectedIds(ids:string[],tx?:QueryExecutor):Promise<Set<string>> {
  if(!ids.length)return new Set();
  const entries=await rows<{orderId:string}>(`SELECT DISTINCT "orderId" FROM public."AdminAuditLog" WHERE "orderId"=ANY($1::text[]) AND "action"='order.payment' AND (strpos("detail",$2)>0 OR strpos("detail",$3)>0)`,[ids,'"to":"PAID"','"from":"PAID"'],tx);
  return new Set(entries.map(row=>row.orderId));
}
