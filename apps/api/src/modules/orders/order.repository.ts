import { randomUUID } from "node:crypto";
import { rows, first, execute, type DbValue } from "../../lib/db-query.js";
import type { OrderRow, OrderItemRow, OrderDeliveryLocationRow, NotificationOutboxRow, ProductRow } from "../../lib/db-rows.js";
import type { QueryExecutor } from "../../lib/pg-transaction.js";
import { getPool } from "../../lib/pg-pool.js";
import { safeDbInteger } from "../../lib/pg-values.js";
export type OrderWithLines = OrderRow & {items:OrderItemRow[]; deliveryLocation:OrderDeliveryLocationRow|null};
export type AdminNotification = Pick<NotificationOutboxRow,"id"|"eventType"|"status"|"attempts"|"lastErrorCode"|"sentAt"|"nextAttemptAt">;
export type AdminOrder = OrderWithLines & {notifications:AdminNotification[]};

// Batch relation reads retain native timestamp decoding. No N+1 or JSON timestamp coercion.
export async function attachLines(orders:OrderRow[],tx:QueryExecutor=getPool()):Promise<OrderWithLines[]> {
  if(!orders.length)return [];
  const ids=orders.map(o=>o.id);
  // A transaction uses a single client, so finish each query before starting the next.
  const items=await rows<OrderItemRow>('SELECT * FROM public."OrderItem" WHERE "orderId"=ANY($1::text[]) ORDER BY "createdAt","id"',[ids],tx);
  const locations=await rows<OrderDeliveryLocationRow>('SELECT * FROM public."OrderDeliveryLocation" WHERE "orderId"=ANY($1::text[])',[ids],tx);
  const grouped=new Map<string,OrderItemRow[]>();for(const item of items){const list=grouped.get(item.orderId)??[];list.push(item);grouped.set(item.orderId,list);}
  const locationById=new Map(locations.map(l=>[l.orderId,l]));
  return orders.map(o=>({...o,items:grouped.get(o.id)??[],deliveryLocation:locationById.get(o.id)??null}));
}
export async function attachAdmin(orders:OrderRow[],tx:QueryExecutor=getPool()):Promise<AdminOrder[]> {
  if(!orders.length)return [];
  const withLines=await attachLines(orders,tx);
  const notifications=await rows<AdminNotification & {orderId:string}>('SELECT "orderId","id","eventType","status","attempts","lastErrorCode","sentAt","nextAttemptAt" FROM public."NotificationOutbox" WHERE "orderId"=ANY($1::text[]) ORDER BY "createdAt","id"',[orders.map(o=>o.id)],tx);
  const grouped=new Map<string,AdminNotification[]>();for(const {orderId,...n} of notifications){const list=grouped.get(orderId)??[];list.push(n);grouped.set(orderId,list);}
  return withLines.map(o=>({...o,notifications:grouped.get(o.id)??[]}));
}
export async function readOrder(id:string,tx:QueryExecutor=getPool()):Promise<OrderWithLines|null>{const row=await first<OrderRow>('SELECT * FROM public."Order" WHERE "id"=$1',[id],tx);return row?(await attachLines([row],tx))[0]:null;}
export async function readAdminOrder(id:string,tx:QueryExecutor=getPool(),lock=false):Promise<AdminOrder|null>{const row=await first<OrderRow>(`SELECT * FROM public."Order" WHERE "id"=$1${lock?" FOR UPDATE":""}`,[id],tx);return row?(await attachAdmin([row],tx))[0]:null;}
export async function requireAdminOrder(id:string,tx:QueryExecutor):Promise<AdminOrder>{const row=await readAdminOrder(id,tx);if(!row)throw new Error("Order missing after mutation");return row;}
export async function readOrderByKey(key:string):Promise<OrderWithLines|null>{const row=await first<OrderRow>('SELECT * FROM public."Order" WHERE "idempotencyKey"=$1',[key]);return row?(await attachLines([row]))[0]:null;}
export async function readOrderByNumber(number:string):Promise<OrderWithLines|null>{const row=await first<OrderRow>('SELECT * FROM public."Order" WHERE "orderNumber"=$1',[number]);return row?(await attachLines([row]))[0]:null;}
export async function orderProducts(ids:string[],sellable:boolean,tx:QueryExecutor){return rows<Pick<ProductRow,"id"|"name"|"sku"|"priceQar"|"published">&{startingPrice:boolean}>(`SELECT "id","name","sku","priceQar","published",
    EXISTS(SELECT 1 FROM public."ProductCategory" pc JOIN public."Category" c ON c."id"=pc."categoryId" LEFT JOIN public."Category" parent ON parent."id"=c."parentId"
      WHERE pc."productId"="Product"."id" AND (c."slug"='outdoor' OR parent."slug"='outdoor')) AS "startingPrice"
    FROM public."Product" WHERE "id"=ANY($1::text[])${sellable?' AND "published" AND "priceQar">0':""} ORDER BY "id"`,[ids],tx);}
export async function insertOrderItem(tx:QueryExecutor,orderId:string,line:Pick<OrderItemRow,"productId"|"productName"|"sku"|"unitPriceQar"|"quantity">&{priceToConfirm?:boolean}){await execute('INSERT INTO public."OrderItem" ("id","orderId","productId","productName","sku","unitPriceQar","quantity","priceToConfirm") VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',[randomUUID(),orderId,line.productId,line.productName,line.sku,line.unitPriceQar,line.quantity,line.priceToConfirm??false],tx);}
export async function insertLocation(tx:QueryExecutor,orderId:string,l:Omit<OrderDeliveryLocationRow,"id"|"orderId"|"createdAt">){await execute('INSERT INTO public."OrderDeliveryLocation" ("id","orderId","latitude","longitude","formattedAddress","countryCode","source","precision","accuracyMeters","area","zone","street","building","unit","landmark","provider","providerRef","confirmedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)',[randomUUID(),orderId,l.latitude,l.longitude,l.formattedAddress,l.countryCode,l.source,l.precision,l.accuracyMeters,l.area,l.zone,l.street,l.building,l.unit,l.landmark,l.provider,l.providerRef,l.confirmedAt],tx);}
// Closed set of order columns. Business decisions and row locks stay in the service.
const editable=["status","paymentStatus","refundRequiredAt","transactionReference","paymentVerifiedAt","paymentVerifiedBy","subtotalQar","editSummary","deliveryChargePending","deliveryFeeQar","deliveryFeeConfirmedAt","deliveryFeeConfirmedBy","priceConfirmationPending","archivedAt","sheetSyncedAt","sheetSyncError"] as const;
type OrderPatch=Partial<Pick<OrderRow,typeof editable[number]>>;
export async function updateLockedOrder(tx:QueryExecutor,id:string,patch:OrderPatch):Promise<void>{
  const keys=editable.filter(k=>patch[k]!==undefined);
  const values:DbValue[]=keys.map(k=>patch[k]!);const sets=keys.map((k,i)=>`"${k}"=$${i+1}`);values.push(new Date(),id);
  const count=await execute(`UPDATE public."Order" SET ${[...sets,`"updatedAt"=$${values.length-1}`].join(",")} WHERE "id"=$${values.length}`,values,tx);
  if(count!==1)throw new Error("Locked order update lost");
}
export const deletableCondition = `"status" IN ('CANCELLED','DELIVERED') AND "paymentStatus"<>'PAID' AND "paymentVerifiedAt" IS NULL AND "refundRequiredAt" IS NULL AND ("status"='CANCELLED' OR "sheetSyncedAt" IS NULL) AND "archivedAt" IS NULL`;
export function isDeletable(order:OrderRow,tab?:"CANCELLED"|"DELIVERED") {return (tab?order.status===tab:order.status==="CANCELLED"||order.status==="DELIVERED")&&order.paymentStatus!=="PAID"&&!order.paymentVerifiedAt&&!order.refundRequiredAt&&(order.status==="CANCELLED"||!order.sheetSyncedAt)&&!order.archivedAt;}
export async function countOrderRows(sql:string,values:DbValue[]=[]){return safeDbInteger((await first<{count:string}>(sql,values))?.count??0);}
