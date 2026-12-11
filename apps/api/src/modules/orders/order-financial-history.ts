import { prisma } from "../../lib/prisma.js";
import type { PrismaClient } from "../../../generated/sqlite/index.js";

// The original paid event is retained even if an administrator later corrects payment to unpaid.
// Chunk queries to avoid SQLite parameter limits; audit details are canonical JSON written by auditRow.
export async function financiallyProtectedIds(ids: string[], client: Pick<PrismaClient, "adminAuditLog"> = prisma as unknown as PrismaClient): Promise<Set<string>> {
  const result = new Set<string>();
  for (let offset = 0; offset < ids.length; offset += 200) {
    const rows = await client.adminAuditLog.findMany({ where: { orderId: { in: ids.slice(offset, offset + 200) }, action: "order.payment", OR: [{ detail: { contains: '"to":"PAID"' } }, { detail: { contains: '"from":"PAID"' } }] }, select: { orderId: true } });
    for (const row of rows) if (row.orderId) result.add(row.orderId);
  }
  return result;
}
