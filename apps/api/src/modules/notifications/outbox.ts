import { randomUUID } from "node:crypto";
import { rows, first, execute, type DbValue } from "../../lib/db-query.js";
import type { NotificationOutboxRow } from "../../lib/db-rows.js";
import type { QueryExecutor } from "../../lib/pg-transaction.js";
import { readOrder, type OrderWithLines } from "../orders/order.repository.js";
import { ApiError } from "../../middleware/error-handler.js";
import { emailSettings, sendEmail } from "./email-provider.js";
import { renderOrderEmail, type NotificationEvent } from "./email-templates.js";
import { SheetsError } from "../sheets/google-auth.js";
import { requiresSheetReconciliation, recordSheetSync, sheetsConfig, syncOrder } from "../sheets/order-sheet.js";
import { sendReviewInvitationEmail } from "../reviews/review-invitations.service.js";

// The outbox: work that must happen after an order or an order change is saved, kept in the database until it is done.
//   ORDER_CREATED (and the payment events): the shop's email about the order, sent once.
//   SHEET_SYNC: bring this order's row in the Google Sheet in line with the order as it is now. One row per order;
//     every relevant change sets it waiting again, and the worker always writes the order's current state, so changes
//     that arrive late, twice or out of order still end with the right row.
// A row is written in the same transaction as the change that needs it, so the change never exists without its job.
//
// Processing is at-least-once and every effect is idempotent: the email carries the same provider idempotency key on
// every attempt, and the sheet row is keyed by order number. A worker claims a row by setting a lease (status
// SENDING, leaseExpiresAt); the lease value is its claim token, and only the holder of the current lease may record
// the result. A lease that runs out means its worker stopped, and another worker takes the row.
//
// Status: PENDING -> SENDING -> SENT, or FAILED after the last attempt (or at once for a request that cannot work).
// DISABLED: the service (email, Google Sheets) was not set up; nothing is sent unless an admin asks.

export const MAX_ATTEMPTS = 6;
// Wait before the 2nd, 3rd... attempt: 1 min, 5 min, 25 min, 2 h, 10 h.
const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 25 * 60_000, 2 * 3_600_000, 10 * 3_600_000];
export const LEASE_MS = 2 * 60_000;
const SHEET_TIMEOUT_MS = 15_000;
const SHEET_EVENT = "SHEET_SYNC";
const REVIEW_INVITE_EVENT = "REVIEW_INVITE";

type WorkRow = NotificationOutboxRow & { order: OrderWithLines };

/** Call inside the transaction that creates the event. The unique key makes a repeat of the same event a no-op. */
export async function recordNotification(tx:QueryExecutor,input:{orderId:string;eventType:NotificationEvent;dedupeKey:string}){
  const settings=emailSettings(),now=new Date();
  await execute(`INSERT INTO public."NotificationOutbox" ("id","dedupeKey","orderId","eventType","recipient","status","nextAttemptAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$7) ON CONFLICT ("dedupeKey") DO NOTHING`,[randomUUID(),input.dedupeKey,input.orderId,input.eventType,settings?.recipient??"",settings?"PENDING":"DISABLED",now],tx);
}
/** Requeue a sheet job atomically. A currently held lease delays the replacement job. */
export async function requestSheetSync(tx:QueryExecutor,orderId:string,now=new Date()){
  const status=sheetsConfig()?"PENDING":"DISABLED";
  await execute(`INSERT INTO public."NotificationOutbox" AS n ("id","dedupeKey","orderId","eventType","recipient","status","nextAttemptAt","updatedAt") VALUES ($1,$2,$3,$4,'',$5,$6,$7) ON CONFLICT ("dedupeKey") DO UPDATE SET "status"=EXCLUDED."status","attempts"=0,"lastErrorCode"=NULL,"leaseExpiresAt"=NULL,"nextAttemptAt"=CASE WHEN n."status"='SENDING' AND n."leaseExpiresAt">$6 THEN n."leaseExpiresAt" ELSE $6 END,"updatedAt"=EXCLUDED."updatedAt"`,[randomUUID(),`sheet-sync:${orderId}`,orderId,SHEET_EVENT,status,now,new Date()],tx);
}

type Outcome = "sent" | "retry" | "failed" | "skipped";
type Result = { ok: true; providerMessageId?: string | null } | { ok: false; code: string; retryable: boolean; detail?: string };

/** Claims the row for this worker. Returns the lease (its claim token), or null when another worker has it or it is not due. */
const dueCondition = `(("status"='PENDING' AND "nextAttemptAt"<=$1) OR ("status"='SENDING' AND "leaseExpiresAt"<=$1) OR ("status"='SENDING' AND "leaseExpiresAt" IS NULL AND "lastAttemptAt"<=$2))`;
async function claim(id:string,now:Date):Promise<Date|null>{
  const lease=new Date(now.getTime()+LEASE_MS);
  const changed=await execute(`UPDATE public."NotificationOutbox" SET "status"='SENDING',"attempts"="attempts"+1,"lastAttemptAt"=$1,"leaseExpiresAt"=$3,"updatedAt"=$4 WHERE "id"=$5 AND ${dueCondition}`,[now,new Date(now.getTime()-LEASE_MS),lease,new Date(),id]);
  return changed===1?lease:null;
}
const finishFields=["status","sentAt","lastErrorCode","recipient","providerMessageId","nextAttemptAt"] as const;
async function finish(id:string,lease:Date,data:Partial<Pick<NotificationOutboxRow,typeof finishFields[number]>>):Promise<boolean>{
  const keys=finishFields.filter(k=>data[k]!==undefined),values:DbValue[]=keys.map(k=>data[k]!);
  const sets=keys.map((k,i)=>`"${k}"=$${i+1}`);values.push(new Date(),id,lease);
  return await execute(`UPDATE public."NotificationOutbox" SET ${sets.join(",")},"leaseExpiresAt"=NULL,"updatedAt"=$${values.length-2} WHERE "id"=$${values.length-1} AND "status"='SENDING' AND "leaseExpiresAt"=$${values.length}`,values)===1;
}

async function sendOrderEmail(row: WorkRow): Promise<Result> {
  const settings = emailSettings();
  try {
    const email = renderOrderEmail(row.order, row.eventType as NotificationEvent);
    const recipient = settings?.recipient ?? row.recipient;
    const result = await sendEmail({ to: recipient, ...email, idempotencyKey: `qleaves-${row.dedupeKey}` });
    if (result.ok === true) return { ok: true, providerMessageId: result.providerMessageId };
    return { ok: false, code: result.code, retryable: result.retryable, detail: result.detail };
  } catch {
    // A template or data problem: recorded as a code only. It will not fix itself, so it is not retried.
    return { ok: false, code: "RENDER_ERROR", retryable: false };
  }
}

async function syncOrderRow(row: WorkRow): Promise<Result | "disabled"> {
  const config = sheetsConfig();
  if (!config) return "disabled";
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new SheetsError("SHEETS_TIMEOUT")), SHEET_TIMEOUT_MS); });
    const written = await Promise.race([syncOrder(row.order, config), limit]);
    if (written || await requiresSheetReconciliation(row.order)) await recordSheetSync([row.order.id], null, written);
    return { ok: true };
  } catch (error) {
    const code = error instanceof SheetsError ? error.code : "SHEETS_SYNC_FAILED";
    // Shown on the order in admin (with its retry button) only for orders that belong in the sheet.
    if (await requiresSheetReconciliation(row.order).catch(() => true)) await recordSheetSync([row.order.id], code);
    return { ok: false, code, retryable: true };
  } finally {
    clearTimeout(timer);
  }
}

/** Does one outbox job now, if it is due and no other worker holds it. Safe to call from several places at once. */
export async function deliverNotification(id: string, now = new Date()): Promise<Outcome> {
  const lease = await claim(id, now);
  if (!lease) return "skipped";

  const job = await first<NotificationOutboxRow>(`SELECT * FROM public."NotificationOutbox" WHERE "id"=$1 AND "status"='SENDING' AND "leaseExpiresAt"=$2`,[id,lease]);
  const order=job?await readOrder(job.orderId):null;
  if (!job || !order) {
    await finish(id, lease, { status: "SENT", sentAt: new Date() });
    return "skipped";
  }

  const row:WorkRow={...job,order};
  const result = row.eventType === SHEET_EVENT ? await syncOrderRow(row)
    : row.eventType === REVIEW_INVITE_EVENT ? await sendReviewInvitationEmail({ orderId: row.order.id, recipient: row.recipient, dedupeKey: row.dedupeKey })
    : await sendOrderEmail(row);
  if (result === "disabled") {
    await finish(id, lease, { status: "DISABLED" });
    return "skipped";
  }
  if (result.ok === true) {
    const recorded = await finish(id, lease, {
      status: "SENT", sentAt: new Date(), lastErrorCode: null,
      ...(row.eventType === SHEET_EVENT ? {} : { recipient: row.eventType === REVIEW_INVITE_EVENT ? row.recipient : emailSettings()?.recipient ?? row.recipient, providerMessageId: result.providerMessageId ?? null }),
    });
    return recorded ? "sent" : "skipped";
  }

  const giveUp = !result.retryable || row.attempts >= MAX_ATTEMPTS;
  const delay = RETRY_DELAYS_MS[Math.min(row.attempts - 1, RETRY_DELAYS_MS.length - 1)];
  await finish(id, lease, giveUp
    ? { status: "FAILED", lastErrorCode: result.code }
    : { status: "PENDING", lastErrorCode: result.code, nextAttemptAt: new Date(now.getTime() + delay) });
  console.warn(JSON.stringify({ level: "warn", event: "outbox-job-not-done", jobId: id, eventType: row.eventType, attempt: row.attempts, code: result.code, ...(result.detail ? { detail: result.detail } : {}), final: giveUp }));
  return giveUp ? "failed" : "retry";
}

/** Does the due jobs, oldest first, within a time budget: all of them, or only one order's. Never throws. */
export async function processOutbox(options: { limit?: number; budgetMs?: number; now?: Date; orderId?: string } = {}) {
  const now = options.now ?? new Date();
  const deadline = Date.now() + (options.budgetMs ?? 20_000);
  const summary = { checked: 0, sent: 0, retry: 0, failed: 0 };
  try {
    const due=await rows<{id:string}>(`SELECT "id" FROM public."NotificationOutbox" WHERE ${dueCondition} AND ($3::text IS NULL OR "orderId"=$3) ORDER BY "nextAttemptAt" ASC,"id" ASC LIMIT $4`,[now,new Date(now.getTime()-LEASE_MS),options.orderId??null,options.limit??10]);
    for (const row of due) {
      if (Date.now() >= deadline) break;
      const outcome = await deliverNotification(row.id, now);
      summary.checked += 1;
      if (outcome !== "skipped") summary[outcome] += 1;
    }
  } catch (error) {
    console.error(JSON.stringify({ level: "error", event: "outbox-worker-error", name: error instanceof Error ? error.name : "unknown" }));
  }
  return summary;
}

/** Earlier name, kept for the worker endpoint and tests. */
export const processDueNotifications = processOutbox;

/** Does the jobs recorded for one order (right after it was saved or changed). Never throws. */
export async function deliverForOrder(orderId: string): Promise<void> {
  await processOutbox({ orderId, limit: 5, budgetMs: 20_000 });
}

const publicFields=["id","orderId","eventType","recipient","status","attempts","lastAttemptAt","nextAttemptAt","lastErrorCode","sentAt","createdAt"] as const;
type PublicNotification=Pick<NotificationOutboxRow,typeof publicFields[number]>;
const publicProjection=publicFields.map(k=>`n."${k}"`).join(",");
export async function listNotifications(filter:{status?:string;limit?:number}){
  return rows<PublicNotification & {order:{orderNumber:string}}>(`SELECT ${publicProjection},jsonb_build_object('orderNumber',o."orderNumber") AS "order" FROM public."NotificationOutbox" n JOIN public."Order" o ON o."id"=n."orderId" WHERE ($1::text IS NULL OR n."status"=$1) ORDER BY n."createdAt" DESC,n."id" ASC LIMIT $2`,[filter.status??null,Math.min(Math.max(filter.limit??50,1),200)]);
}

/** An admin asks for a job to be done again now. Starts a fresh set of attempts. */
export async function retryNotification(id: string) {
  const row = await first<Pick<NotificationOutboxRow,"id"|"status"|"eventType">>('SELECT "id","status","eventType" FROM public."NotificationOutbox" WHERE "id"=$1',[id]);
  if (!row) throw new ApiError(404, "NOTIFICATION_NOT_FOUND", "Notification not found");
  if (row.status === "SENT") throw new ApiError(409, "NOTIFICATION_ALREADY_SENT", "This email was already sent");
  const sheet = row.eventType === SHEET_EVENT;
  if (sheet ? !sheetsConfig() : !emailSettings()) {
    throw new ApiError(409, sheet ? "SHEETS_NOT_CONFIGURED" : "EMAIL_NOT_CONFIGURED", sheet ? "Google Sheets is not set up yet" : "Order emails are not set up on this server yet");
  }
  const now = new Date();
  const reset=await execute(`UPDATE public."NotificationOutbox" SET "status"='PENDING',"attempts"=0,"nextAttemptAt"=$1,"lastErrorCode"=NULL,"leaseExpiresAt"=NULL,"updatedAt"=$2 WHERE "id"=$3 AND "status" IN ('FAILED','DISABLED','PENDING')`,[now,new Date(),id]);
  if(reset===1)await deliverNotification(id,now);
  return first<PublicNotification>(`SELECT ${publicProjection} FROM public."NotificationOutbox" n WHERE n."id"=$1`,[id]);
}
