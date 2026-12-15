import { z } from "zod";
import { rows, first, type DbValue } from "../../lib/db-query.js";
import { safeDbInteger } from "../../lib/pg-values.js";
import type { OrderRow } from "../../lib/db-rows.js";
import { attachAdmin,readAdminOrder,deletableCondition,countOrderRows } from "./order.repository.js";
import { ApiError } from "../../middleware/error-handler.js";
import { pageOf, pageQuerySchema, qatarDayOf, qatarDayStart, skipFor, type Page } from "../../lib/paging.js";
import { financiallyProtectedIds } from "./order-financial-history.js";

// Paged admin views of orders and invoices: filtering, counting and adding up happen in the database, so the
// admin stays quick with thousands of orders.

export const ORDER_TABS = {
  PENDING: ["PENDING"],
  CONFIRMED: ["CONFIRMED"],
  CANCELLED: ["CANCELLED"],
  DELIVERED: ["DELIVERED"],
} as const;
export type OrderTab = keyof typeof ORDER_TABS;

export const orderPageSchema = pageQuerySchema.extend({
  tab: z.enum(["PENDING", "CONFIRMED", "CANCELLED", "DELIVERED"]).default("PENDING"),
  sort: z.enum(["newest", "oldest", "total-desc"]).default("newest"),
  archive: z.enum(["active", "archived"]).default("active"),
});

const searchCondition = `($1::text IS NULL OR strpos(lower("orderNumber"),lower($1))>0 OR strpos(lower("customerName"),lower($1))>0 OR strpos(lower("phone"),lower($1))>0)`;
export async function listOrdersPage(query:z.infer<typeof orderPageSchema>) {
  if(query.archive==="archived"&&query.tab!=="DELIVERED")throw new ApiError(400,"VALIDATION_ERROR","Archived orders are delivered orders");
  const condition=`${searchCondition} AND "status"=$2::public."OrderStatus" AND ${query.archive==="archived"?'"archivedAt" IS NOT NULL':'"archivedAt" IS NULL'}`;
  const order=query.sort==="oldest"?'"createdAt" ASC,"id" ASC':query.sort==="total-desc"?'"subtotalQar" DESC,"createdAt" DESC,"id" ASC':'"createdAt" DESC,"id" ASC';
  const values=[query.q??null,query.tab];
  const [base,totalItems,grouped]=await Promise.all([
    rows<OrderRow>(`SELECT * FROM public."Order" WHERE ${condition} ORDER BY ${order} LIMIT $3 OFFSET $4`,[...values,query.pageSize,skipFor(query.page,query.pageSize)]),
    countOrderRows(`SELECT count(*) AS count FROM public."Order" WHERE ${condition}`,values),
    rows<{status:OrderTab;count:string}>(`SELECT "status",count(*) AS count FROM public."Order" WHERE "archivedAt" IS NULL AND ${searchCondition} GROUP BY "status"`,[query.q??null])
  ]);
  const counts:Record<OrderTab,number>={PENDING:0,CONFIRMED:0,CANCELLED:0,DELIVERED:0};for(const row of grouped)counts[row.status]=safeDbInteger(row.count);
  const items=await attachAdmin(base),protectedIds=await financiallyProtectedIds(items.map(o=>o.id));
  return {...pageOf(items.map(o=>({...o,hasFinancialHistory:protectedIds.has(o.id)})),query.page,query.pageSize,totalItems),counts};
}
export async function orderIdsInTab(tab:"CANCELLED"|"DELIVERED"):Promise<string[]> {
  const ids=(await rows<{id:string}>(`SELECT "id" FROM public."Order" WHERE ${deletableCondition} AND "status"=$1::public."OrderStatus"`,[tab])).map(o=>o.id);
  const protectedIds=await financiallyProtectedIds(ids);return ids.filter(id=>!protectedIds.has(id));
}
export async function getAdminOrder(id:string){const order=await readAdminOrder(id);if(!order)throw new ApiError(404,"ORDER_NOT_FOUND","Order not found");return {...order,hasFinancialHistory:(await financiallyProtectedIds([id])).has(id)};}

export const invoicePageSchema = pageQuerySchema.extend({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  payment: z.enum(["all", "paid", "unpaid"]).default("all"),
});

const nextDay = (day: string) => new Date(qatarDayStart(day).getTime() + 24 * 60 * 60 * 1000);

/** Invoices: every order that was not declined, newest first, with totals for the whole filter and per day. */
export async function listInvoicesPage(query:z.infer<typeof invoicePageSchema>){
  const start=query.from?qatarDayStart(query.from):null,end=query.to?nextDay(query.to):null;
  const filter=`${searchCondition} AND "status"<>'CANCELLED' AND ($2::timestamp IS NULL OR "createdAt">=$2) AND ($3::timestamp IS NULL OR "createdAt"<$3) AND ($4::text='all' OR ($4='paid' AND "paymentStatus"='PAID') OR ($4='unpaid' AND "paymentStatus"<>'PAID'))`;
  const args:DbValue[]=[query.q?.replace(/^INV-/i,"")??null,start,end,query.payment];
  const sum=async (params:DbValue[])=>{
    const result=await first<{count:string;paid:string;unpaid:string}>(`SELECT count(*) AS count,COALESCE(sum("subtotalQar"::bigint+"deliveryFeeQar") FILTER(WHERE "paymentStatus"='PAID'),0) AS paid,COALESCE(sum("subtotalQar"::bigint+"deliveryFeeQar") FILTER(WHERE "paymentStatus"<>'PAID'),0) AS unpaid FROM public."Order" WHERE ${filter}`,params);
    const paidQar=safeDbInteger(result?.paid??0),unpaidQar=safeDbInteger(result?.unpaid??0);return {count:safeDbInteger(result?.count??0),totalQar:safeDbInteger(paidQar+unpaidQar),paidQar,unpaidQar};
  };
  const [base,totals]=await Promise.all([rows<OrderRow>(`SELECT * FROM public."Order" WHERE ${filter} ORDER BY "createdAt" DESC,"id" ASC LIMIT $5 OFFSET $6`,[...args,query.pageSize,skipFor(query.page,query.pageSize)]),sum(args)]);
  const items=await attachAdmin(base),days=[...new Set(items.map(order=>qatarDayOf(order.createdAt)))];
  const dayTotals=Object.fromEntries(await Promise.all(days.map(async day=>[day,(await sum([args[0],new Date(Math.max(qatarDayStart(day).getTime(),start?.getTime()??0)),new Date(Math.min(nextDay(day).getTime(),end?.getTime()??Infinity)),query.payment])).totalQar] as const)));
  return {...pageOf(items,query.page,query.pageSize,totals.count),totals,dayTotals};
}
