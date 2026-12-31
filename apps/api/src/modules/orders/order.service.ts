import { createHash, randomInt, randomUUID } from "node:crypto";
import { rows, first, execute, transaction } from "../../lib/db-query.js";
import type { OrderRow } from "../../lib/db-rows.js";
import { safeDbInteger } from "../../lib/pg-values.js";
import { isConstraintViolation, isPgUnavailable } from "../../lib/pg-errors.js";
import { attachAdmin, attachLines, readOrderByKey, readOrder, readAdminOrder, requireAdminOrder, orderProducts, insertOrderItem, insertLocation, updateLockedOrder, isDeletable, type OrderWithLines } from "./order.repository.js";
import { ApiError } from "../../middleware/error-handler.js";
import { getStoreSettings } from "../admin/store-settings.service.js";
import { fawranRecipient } from "./fawran.js";
import type { AcceptEditedOrderInput, ConfirmPricesInput, CreateOrderInput } from "./order.schemas.js";
import type { OrderChange } from "./order-changes.js";
import { deliveryChargeToConfirm, FREE_DELIVERY_THRESHOLD_QAR } from "../../lib/delivery.js";
import { isInQatar, municipalityAt, reverseGeocode } from "../../lib/geo/qatar.js";
import { isQatarContactPhone } from "./qatar-phone.js";
import { financiallyProtectedIds } from "./order-financial-history.js";
import { auditRow, insertAudit, type Actor } from "../admin/audit.js";
import { recordNotification, requestSheetSync } from "../notifications/outbox.js";
import { createDeliveryReviewInvitations, revokeDeliveryReviewInvitations } from "../reviews/review-invitations.service.js";

// A confirmation older than this (or from the future) is treated as stale: the customer must confirm again.
const LOCATION_CONFIRMATION_MAX_AGE_MS = 6 * 60 * 60 * 1000;
const CLOCK_SKEW_MS = 5 * 60 * 1000;

function checkedLocation(location: CreateOrderInput["deliveryLocation"], now = Date.now()) {
  if (!location) return null;
  if (!isInQatar(location.latitude, location.longitude)) {
    throw new ApiError(400, "LOCATION_OUTSIDE_QATAR", "The delivery location must be in Qatar");
  }
  const confirmedAt = new Date(location.confirmedAt);
  if (!(confirmedAt.getTime() <= now + CLOCK_SKEW_MS && confirmedAt.getTime() >= now - LOCATION_CONFIRMATION_MAX_AGE_MS)) {
    throw new ApiError(400, "LOCATION_CONFIRMATION_STALE", "Please confirm the delivery location again");
  }
  // The neighbourhood: the customer's own wording if they gave one, otherwise our Qatar index's name for the point.
  const area = location.area ?? reverseGeocode(location.latitude, location.longitude, "en").area;
  return {
    latitude: location.latitude,
    longitude: location.longitude,
    formattedAddress: location.formattedAddress,
    countryCode: "QA",
    source: location.source,
    precision: location.precision,
    accuracyMeters: location.accuracyMeters ?? null,
    area,
    zone: location.zone ?? null,
    street: location.street ?? null,
    building: location.building ?? null,
    unit: location.unit ?? null,
    landmark: location.landmark ?? null,
    provider: location.provider ?? null,
    providerRef: location.providerRef ?? null,
    confirmedAt,
  };
}

const QATAR_UTC_OFFSET = "+03:00";

type PersistedOrderStatus =
  | "PENDING"
  | "CONFIRMED"
  | "DELIVERED"
  | "CANCELLED";

type OrderStatusInput =
  | PersistedOrderStatus
  | "pending"
  | "accepted"
  | "declined"
  | "completed";

const semiStatusMap: Record<
  "pending" | "accepted" | "declined" | "completed",
  "PENDING" | "CONFIRMED" | "CANCELLED" | "DELIVERED"
> = {
  pending: "PENDING",
  accepted: "CONFIRMED",
  declined: "CANCELLED",
  completed: "DELIVERED",
};

const activeOrderTransitions: PersistedOrderStatus[] = [
  "PENDING",
  "CONFIRMED",
  "DELIVERED",
  "CANCELLED",
];

const allowedTransitions: Record<PersistedOrderStatus, PersistedOrderStatus[]> = {
  // Reopening is a correction, not deletion. Archived orders must be unarchived first.
  PENDING: activeOrderTransitions,
  CONFIRMED: activeOrderTransitions,
  DELIVERED: ["PENDING"],
  CANCELLED: [],
};

function normalizeStatus(status: OrderStatusInput): PersistedOrderStatus {
  return status === "pending" || status === "accepted" || status === "declined" || status === "completed"
    ? semiStatusMap[status]
    : status;
}

function qatarDateParts(date: Date): { year: string; month: string; day: string } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Qatar",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const pick = (type: "year" | "month" | "day") => parts.find((part) => part.type === type)?.value ?? "";
  return { year: pick("year"), month: pick("month"), day: pick("day") };
}

function qatarDateKey(date: Date): string {
  const { year, month, day } = qatarDateParts(date);
  return `${year}-${month}-${day}`;
}

function qatarDayRange(date = new Date()): { start: Date; end: Date } {
  const key = qatarDateKey(date);
  const start = new Date(`${key}T00:00:00${QATAR_UTC_OFFSET}`);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

const ORDER_SUFFIX_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

// QL-YYYYMMDD-XXXXXX with a random suffix (36^6, about 2 billion per day). Two orders in the same millisecond
// no longer share a number; the unique index still guards it and createOrder retries on the rare clash.
function orderNumber() {
  const { year, month, day } = qatarDateParts(new Date());
  let suffix = "";
  for (let index = 0; index < 6; index += 1) suffix += ORDER_SUFFIX_ALPHABET[randomInt(ORDER_SUFFIX_ALPHABET.length)];
  return `QL-${year}${month}${day}-${suffix}`;
}

function uniqueViolationOn(error: unknown, field: "idempotencyKey"|"orderNumber"): boolean {
  return isConstraintViolation(error,"23505",`Order_${field}_key`);
}

const ORDER_NUMBER_ATTEMPTS = 3;

export type CreatedOrder = OrderWithLines;

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value as Record<string, unknown>).filter((key) => (value as Record<string, unknown>)[key] !== undefined).sort()
      .map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/** SHA-256 of the validated order request: the same order sent again gives the same fingerprint. */
export function requestFingerprint(input: CreateOrderInput): string {
  return createHash("sha256").update(canonical(input)).digest("hex");
}

/**
 * The order already saved under this key, if any. The same key with a different request is refused: it never
 * returns someone else's order, and never places a second one.
 */
export async function findOrderForKey(idempotencyKey: string, fingerprint: string): Promise<CreatedOrder | null> {
  const existing = await readOrderByKey(idempotencyKey);
  if (!existing) return null;
  if (existing.requestFingerprint && existing.requestFingerprint !== fingerprint) {
    throw new ApiError(409, "IDEMPOTENCY_KEY_REUSED", "This order request does not match the order already received with the same key");
  }
  return existing;
}

// Places an order exactly once per key. A retry (double tap, a timeout after the order was saved, a reload) gets the
// order that already exists, and two simultaneous requests with the same key cannot both create one: the unique
// index lets one win and the other returns the winner's order. The key is required; a database without the key
// column is a failed release, so the error surfaces instead of orders being taken without protection.
export async function createOrder(
  input: CreateOrderInput,
  idempotencyKey: string,
  fingerprint = requestFingerprint(input),
): Promise<{ order: CreatedOrder; replayed: boolean }> {
  const existing = await findOrderForKey(idempotencyKey, fingerprint);
  if (existing) return { order: existing, replayed: true };
  // Validate new orders after replay lookup, so historical saved requests remain recoverable.
  if (!isQatarContactPhone(input.phone)) throw new ApiError(400, "VALIDATION_ERROR", "Enter a Qatar phone number with eight digits");
  if (input.paymentMethod === "FAWRAN" && !fawranRecipient()) {
    throw new ApiError(409, "FAWRAN_UNAVAILABLE", "Account Transfer is currently unavailable");
  }

  // Checked before anything is written: a bad location never leaves a half-made order behind.
  checkedLocation(input.deliveryLocation);

  const settings = await getStoreSettings();
  if (!settings.orderingEnabled) {
    throw new ApiError(503, "ORDERING_DISABLED", "Ordering is currently unavailable");
  }

  let numberClashes = 0;
  for (;;) {
    try {
      return { order: await insertOrder(input, idempotencyKey, fingerprint), replayed: false };
    } catch (error) {
      if (uniqueViolationOn(error, "idempotencyKey")) {
        const winner = await findOrderForKey(idempotencyKey, fingerprint);
        if (winner) return { order: winner, replayed: true };
      }
      if (uniqueViolationOn(error, "orderNumber") && ++numberClashes < ORDER_NUMBER_ATTEMPTS) continue;
      // A network failure may be an uncertain commit; read back the idempotent result, never blindly replay.
      if (isPgUnavailable(error)) {
        const winner = await findOrderForKey(idempotencyKey,fingerprint).catch(readError => {
          if (isPgUnavailable(readError)) return null;
          throw readError;
        });
        if (winner) return {order:winner,replayed:true};
      }
      throw error;
    }
  }
}

async function insertOrder(input: CreateOrderInput, idempotencyKey: string, fingerprint: string) {
  return transaction(async tx => {
    const quantities = new Map<string, number>();
    for (const item of input.items) {
      quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
    }
    if ([...quantities.values()].some((quantity) => quantity > 100)) {
      throw new ApiError(400, "VALIDATION_ERROR", "Order at most 100 units per product");
    }

    // Prices, names and SKUs come from the database at this moment, never from the request; the order
    // items keep them as a snapshot so later price or name changes never rewrite an old order.
    const products = await orderProducts([...quantities.keys()],true,tx);
    if (products.length !== quantities.size) {
      throw new ApiError(400, "PRODUCT_NOT_FOUND", "One or more products are unavailable");
    }
    // The customer agreed to a total. If a price changed since, nothing is charged at the new price without asking.
    const priced = products.reduce((total, product) => total + product.priceQar * quantities.get(product.id)!, 0);
    if (input.expectedSubtotalQar !== undefined && input.expectedSubtotalQar !== priced) {
      throw new ApiError(409, "PRICE_CHANGED", "Prices have changed since this order was prepared", {
        subtotalQar: priced,
        items: products.map((product) => ({ productId: product.id, name: product.name, priceQar: product.priceQar })),
      });
    }

    // Checkout records the database-backed product snapshots.
    const items = products.map((product) => ({
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      unitPriceQar: product.priceQar,
      quantity: quantities.get(product.id)!,
      priceToConfirm: product.startingPrice,
    }));

    const orderId = randomUUID();
    if(!Number.isSafeInteger(priced)||priced>2147483647)throw new ApiError(400,"VALIDATION_ERROR","Order total is too large");
    await execute(`INSERT INTO public."Order" ("id","orderNumber","idempotencyKey","requestFingerprint","customerName","phone","email","addressLine1","area","deliveryNotes","paymentMethod","transactionReference","subtotalQar","deliveryFeeQar","deliveryChargePending","deliveryLocationManual","updatedAt","priceConfirmationPending") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,0,$14,$15,$16,$17)`, [orderId,orderNumber(),idempotencyKey,fingerprint,input.customerName,input.phone,input.email ?? null,input.addressLine1,(input.deliveryLocation&&municipalityAt(input.deliveryLocation.latitude,input.deliveryLocation.longitude)?.label)||input.area,input.deliveryNotes??null,input.paymentMethod,input.transactionReference??null,priced,deliveryChargeToConfirm(priced),!input.deliveryLocation&&input.deliveryLocationManual===true,new Date(),items.some(item=>item.priceToConfirm)],tx);
    for(const item of items)await insertOrderItem(tx,orderId,item);
    if(input.deliveryLocation)await insertLocation(tx,orderId,checkedLocation(input.deliveryLocation)!);
    const order=await readOrder(orderId,tx);
    if(!order)throw new Error("Inserted order missing");
    // The admin's new-order email is recorded with the order itself: both are saved or neither is.
    await recordNotification(tx, { orderId: order.id, eventType: "ORDER_CREATED", dedupeKey: `order-created:${order.id}` });
    // And its Google Sheet job (the sheet only lists completed, paid orders, so for now this has nothing to write).
    await requestSheetSync(tx, order.id);
    return order;
  }, {attempts:3});
}

export async function listOrders(includeArchived = false) {
  const orders = await attachAdmin(await rows<OrderRow>(`SELECT * FROM public."Order" ${includeArchived?"":'WHERE "archivedAt" IS NULL'} ORDER BY "createdAt" DESC,"id" ASC`));
  const protectedIds = includeArchived ? new Set<string>() : await financiallyProtectedIds(orders.map(order => order.id));
  return orders.map(order => ({ ...order, hasFinancialHistory: protectedIds.has(order.id) }));
}

export async function updateOrderStatus(id: string, status: OrderStatusInput, actor: Actor, restore = false, keepPayment = false) {
  const persistedStatus = normalizeStatus(status);

  return transaction(async tx => {
    const order = await readAdminOrder(id,tx,true);
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found");

    if (order.status === persistedStatus && !restore) return order;

    if (order.archivedAt) throw new ApiError(409, "ORDER_ARCHIVED", "Unarchive this order before changing its status");
    const currentStatus = order.status as PersistedOrderStatus;
    if (restore ? currentStatus !== "CANCELLED" || persistedStatus !== "PENDING" :
        !allowedTransitions[currentStatus]?.includes(persistedStatus)) {
      throw new ApiError(
        409,
        "INVALID_ORDER_TRANSITION",
        `Order cannot move from ${currentStatus} to ${persistedStatus}`,
      );
    }
    if (restore) {
      if (order.sheetSyncedAt || (order.paymentStatus === "PAID" ? !keepPayment || !order.refundRequiredAt : !!order.refundRequiredAt || !!order.paymentVerifiedAt || keepPayment)) {
        throw new ApiError(409, "ORDER_PAYMENT_FINAL", "Resolve this order's financial follow-up before restoring it");
      }
      const orderable = (await orderProducts(order.items.map(item=>item.productId),true,tx)).length;
      if (!order.items.length || orderable !== new Set(order.items.map((item) => item.productId)).size) {
        throw new ApiError(409, "PRODUCT_NOT_AVAILABLE", "Restore requires all plants to be published and priced");
      }
    }

    if (persistedStatus === "DELIVERED" && (order.priceConfirmationPending || order.items.some((item) => item.priceToConfirm && !item.priceConfirmedAt))) {
      throw new ApiError(409, "PRICE_CONFIRMATION_PENDING", "Confirm all outdoor plant surcharges before marking this order delivered");
    }
    if (persistedStatus === "CONFIRMED" && order.priceConfirmationPending) {
      throw new ApiError(409, "PRICE_CONFIRMATION_PENDING", "Confirm all outdoor plant surcharges before accepting this order");
    }
    if (persistedStatus === "DELIVERED" && order.deliveryChargePending) {
      throw new ApiError(409, "DELIVERY_CHARGE_PENDING", "Confirm the delivery charge before marking this order delivered");
    }

    // Parent row is locked before reading state and financial history. All writes use the same transaction.
    await updateLockedOrder(tx,id,{status:persistedStatus,...(restore?(keepPayment?{refundRequiredAt:null}:{paymentStatus:"PENDING",transactionReference:null,paymentVerifiedAt:null,paymentVerifiedBy:null}):{})});
    if (persistedStatus === "DELIVERED" && currentStatus !== "DELIVERED") {
      await createDeliveryReviewInvitations(tx, order);
    } else if (currentStatus === "DELIVERED" && persistedStatus !== "DELIVERED") {
      await revokeDeliveryReviewInvitations(tx, id);
    }
    const refundRequired=persistedStatus==="CANCELLED"&&order.paymentStatus==="PAID";
    if(refundRequired)await updateLockedOrder(tx,id,{refundRequiredAt:new Date()});
    await insertAudit(tx,auditRow(actor,"order.status",order,{from:currentStatus,to:persistedStatus,...(currentStatus==="DELIVERED"?{reopened:true,paymentRetained:order.paymentStatus==="PAID"}:{}),...(restore?{restored:true,...(keepPayment?{paymentRetained:true,refundFollowUp:"WITHDRAWN_ORDER_RESTORED",previousRefundRequiredAt:order.refundRequiredAt}:{})}:{}),...(refundRequired?{refundFollowUp:"REQUIRED"}:{})}));
    await requestSheetSync(tx, id);
    return requireAdminOrder(id,tx);
  });
}

export async function acceptEditedOrder(id: string, input: AcceptEditedOrderInput, actor: Actor) {
  return transaction(async tx => {
    const order = await readAdminOrder(id,tx,true);
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found");
    if (order.status !== "PENDING") {
      throw new ApiError(409, "ORDER_NOT_PENDING", "Only pending orders can be edited before acceptance");
    }

    // Claim the order first: if another request has just accepted, declined or edited it, this one stops here
    // before any order lines are changed. (If a later check fails, the whole transaction, this claim included, is undone.)
    if (order.paymentStatus === "PAID") {
      throw new ApiError(409, "ORDER_PAYMENT_FINAL", "Use Accept without edits for a paid order");
    }
    await updateLockedOrder(tx,id,{status:"CONFIRMED"});

    const editIds = input.items.map((item) => item.orderItemId);
    if (new Set(editIds).size !== editIds.length || input.items.length !== order.items.length) {
      throw new ApiError(400, "INVALID_ORDER_EDIT", "Every order line must be included exactly once");
    }

    const originalById = new Map(order.items.map(item=>[item.id,item] as const));
    for (const edit of input.items) {
      if (!originalById.has(edit.orderItemId)) {
        throw new ApiError(400, "INVALID_ORDER_EDIT", "Edited order contains an unknown order line");
      }
    }

    const included = input.items.filter((item) => item.included);
    if (!included.length) {
      throw new ApiError(400, "EMPTY_ORDER", "At least one item must be included");
    }

    const targetIds = [...new Set(included.map((item) => item.productId))];
    const products=await orderProducts(targetIds,false,tx);
    if (products.length !== targetIds.length) {
      throw new ApiError(400, "PRODUCT_NOT_FOUND", "One or more replacement products are unavailable");
    }
    const productById = new Map(products.map(product=>[product.id,product] as const));

    for (const edit of included) {
      const original = originalById.get(edit.orderItemId)!;
      const target = productById.get(edit.productId)!;
      if (edit.productId !== original.productId && (!target.published || target.priceQar <= 0)) {
        throw new ApiError(400, "PRODUCT_NOT_AVAILABLE", `${target.name} is not available for substitution`);
      }
    }

    const resultingLines = included.map((edit) => {
      const original = originalById.get(edit.orderItemId)!;
      const product = productById.get(edit.productId)!;
      const unitPriceQar = edit.productId === original.productId
        ? original.unitPriceQar
        : product.priceQar;
      return {
        // A line that keeps its product keeps its row, so its review and invitation stay attached to it.
        keptId: edit.productId === original.productId ? original.id : null,
        productId: product.id,
        productName: edit.productId === original.productId ? original.productName : product.name,
        sku: edit.productId === original.productId ? original.sku : product.sku,
        unitPriceQar,
        quantity: edit.quantity,
        // A kept line keeps its own confirmation; a substituted outdoor plant starts unconfirmed.
        priceToConfirm: edit.productId === original.productId ? original.priceToConfirm : product.startingPrice,
        priceUnconfirmed: edit.productId === original.productId ? original.priceToConfirm && !original.priceConfirmedAt : product.startingPrice,
      };
    });
    const subtotalQar = resultingLines.reduce(
      (total, item) => total + item.unitPriceQar * item.quantity,
      0,
    );

    const changes: OrderChange[] = [];
    for (const edit of input.items) {
      const original = originalById.get(edit.orderItemId)!;
      if (!edit.included) {
        changes.push({ type: "removed", name: original.productName, quantity: original.quantity });
      } else if (edit.productId !== original.productId) {
        changes.push({ type: "replaced", from: original.productName, to: productById.get(edit.productId)!.name, quantity: edit.quantity });
      } else if (edit.quantity !== original.quantity) {
        changes.push({ type: "quantity", name: original.productName, from: original.quantity, to: edit.quantity });
      }
    }

    if(!Number.isSafeInteger(subtotalQar)||subtotalQar>2147483647)throw new ApiError(400,"VALIDATION_ERROR","Order total is too large");
    const keptIds=resultingLines.flatMap(line=>line.keptId?[line.keptId]:[]);
    await execute('DELETE FROM public."OrderItem" WHERE "orderId"=$1 AND NOT ("id"=ANY($2::text[]))',[id,keptIds],tx);
    for(const line of resultingLines){
      if(line.keptId)await execute('UPDATE public."OrderItem" SET "quantity"=$1 WHERE "id"=$2',[line.quantity,line.keptId],tx);
      else await insertOrderItem(tx,id,line);
    }
    // A swapped-in outdoor plant can only be priced once it is on the order, so the edit is saved and the
    // order stays Pending until the surcharge is confirmed and it is accepted.
    const priceOpen = resultingLines.some(line=>line.priceUnconfirmed);
    const status = priceOpen ? "PENDING" : "CONFIRMED";
    // Changes saved earlier while the order waited stay in the customer's summary.
    const allChanges = [...(order.editSummary ? JSON.parse(order.editSummary) as OrderChange[] : []), ...changes];
    const freeDelivery = subtotalQar >= FREE_DELIVERY_THRESHOLD_QAR;
    await insertAudit(tx,auditRow(actor,"order.edit",order,{status:{from:"PENDING",to:status},subtotalQar:{from:order.subtotalQar,to:subtotalQar},changes:changes.length,...(freeDelivery&&order.deliveryFeeQar>0?{deliveryFeeQar:{from:order.deliveryFeeQar,to:0}}:{})}));
    await requestSheetSync(tx,id);
    await updateLockedOrder(tx,id,{status,subtotalQar,priceConfirmationPending:priceOpen,editSummary:allChanges.length?JSON.stringify(allChanges):null,
      ...(freeDelivery
        ? { deliveryFeeQar: 0, deliveryChargePending: false, deliveryFeeConfirmedAt: null, deliveryFeeConfirmedBy: null }
        : order.deliveryFeeConfirmedAt ? {} : { deliveryChargePending: deliveryChargeToConfirm(subtotalQar) })});
    return requireAdminOrder(id,tx);
  });
}

// The admin enters the delivery charge agreed with the customer (0 is allowed). It is added to the invoice total.
// A charge can be corrected while the order is open; every confirmation or correction is recorded with the admin's
// name. Once the order is paid the charge is final: the customer has already paid a total that included it.
export async function confirmDeliveryFee(id: string, deliveryFeeQar: number, actor: Actor) {
  return transaction(async tx => {
    const order = await readAdminOrder(id,tx,true);
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found");
    if (order.status === "CANCELLED") throw new ApiError(409, "ORDER_CLOSED", "A declined order cannot be changed");
    if (order.paymentStatus === "PAID") {
      throw new ApiError(409, "DELIVERY_FEE_FINAL", "This order is already paid, so its delivery charge can no longer be changed");
    }
    if (deliveryFeeQar > 0 && order.subtotalQar >= FREE_DELIVERY_THRESHOLD_QAR) {
      throw new ApiError(409, "FREE_DELIVERY_APPLIES", "Orders of QAR 150 or more qualify for free delivery");
    }
    const previous: number | null = order.deliveryFeeConfirmedAt ? order.deliveryFeeQar : null;
    if (previous === deliveryFeeQar) return requireAdminOrder(id,tx);

    await updateLockedOrder(tx,id,{deliveryFeeQar,deliveryChargePending:false,deliveryFeeConfirmedAt:new Date(),deliveryFeeConfirmedBy:actor.name});
    await insertAudit(tx,auditRow(actor,"order.deliveryFee",order,{from:previous,to:deliveryFeeQar}));
    await requestSheetSync(tx, id);
    return requireAdminOrder(id,tx);
  });
}

// The admin enters an additional surcharge per unit for each plant sold at a starting price.
// Base price is recoverable as (unitPriceQar - priceSurchargeQar), so correcting a surcharge before
// payment replaces the previous surcharge rather than accumulating on top of it.
export async function confirmPrices(id: string, prices: ConfirmPricesInput["items"], actor: Actor) {
  return transaction(async tx => {
    const order = await readAdminOrder(id,tx,true);
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found");
    if (order.status === "CANCELLED") throw new ApiError(409, "ORDER_CLOSED", "A declined order cannot be changed");
    if (order.paymentStatus === "PAID") throw new ApiError(409, "PRICE_FINAL", "This order is already paid, so its prices can no longer be changed");

    const surcharges = new Map(prices.map(price => [price.orderItemId, price.surchargeQar]));
    const toConfirm = order.items.filter(item => item.priceToConfirm);
    if (!toConfirm.length || surcharges.size !== prices.length || surcharges.size !== toConfirm.length || !toConfirm.every(item => surcharges.has(item.id))) {
      throw new ApiError(400, "INVALID_PRICE_CONFIRMATION", "Enter a surcharge for each plant that needs confirmation, once");
    }

    const updatedUnits = new Map<string, { unitPriceQar: number; surchargeQar: number }>();
    for (const item of toConfirm) {
      const baseUnitPriceQar = item.unitPriceQar - (item.priceSurchargeQar ?? 0);
      const surchargeQar = surcharges.get(item.id)!;
      const newUnitPriceQar = baseUnitPriceQar + surchargeQar;
      if (!Number.isSafeInteger(newUnitPriceQar) || newUnitPriceQar <= 0 || newUnitPriceQar > 2147483647) {
        throw new ApiError(400, "VALIDATION_ERROR", "Unit price is out of range");
      }
      updatedUnits.set(item.id, { unitPriceQar: newUnitPriceQar, surchargeQar });
    }

    const subtotalQar = order.items.reduce((total, item) => total + (updatedUnits.get(item.id)?.unitPriceQar ?? item.unitPriceQar) * item.quantity, 0);
    if (!Number.isSafeInteger(subtotalQar) || subtotalQar > 2147483647) throw new ApiError(400, "VALIDATION_ERROR", "Order total is too large");

    const now = new Date();
    for (const item of toConfirm) {
      const next = updatedUnits.get(item.id)!;
      await execute(
        'UPDATE public."OrderItem" SET "unitPriceQar"=$1,"priceSurchargeQar"=$2,"priceConfirmedAt"=$3,"priceConfirmedBy"=$4 WHERE "id"=$5',
        [next.unitPriceQar, next.surchargeQar, now, actor.name, item.id],
        tx,
      );
    }
    const freeDelivery = subtotalQar >= FREE_DELIVERY_THRESHOLD_QAR;
    await updateLockedOrder(tx,id,{subtotalQar,priceConfirmationPending:false,
      ...(freeDelivery
        ? { deliveryFeeQar: 0, deliveryChargePending: false, deliveryFeeConfirmedAt: null, deliveryFeeConfirmedBy: null }
        : order.deliveryFeeConfirmedAt ? {} : { deliveryChargePending: deliveryChargeToConfirm(subtotalQar) })});
    await insertAudit(tx,auditRow(actor,"order.price",order,{subtotalQar:{from:order.subtotalQar,to:subtotalQar},...(freeDelivery&&order.deliveryFeeQar>0?{deliveryFeeQar:{from:order.deliveryFeeQar,to:0}}:{})}));
    await requestSheetSync(tx, id);
    return requireAdminOrder(id,tx);
  });
}

// Payment status is set by an authorised admin only (cash on delivery or Fawran). A declined or delivered order
// whose payment is already verified can never be changed, and an order is not marked paid while its delivery
// charge is still to be confirmed, because its total is not final. A missing order is a 404; any other failure
// (for example the database being down) keeps its own error.
export async function updatePaymentStatus(
  id: string,
  paymentStatus: "PAID" | "PENDING",
  actor: Actor,
) {
  return transaction(async tx => {
    const order = await readAdminOrder(id,tx,true);
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found");
    if (order.paymentStatus === paymentStatus) return requireAdminOrder(id,tx);
    if (order.archivedAt) throw new ApiError(409, "ORDER_ARCHIVED", "Unarchive this order before correcting payment");
    if (order.paymentStatus === "PAID" && order.status === "CANCELLED") {
      throw new ApiError(409, "ORDER_PAYMENT_FINAL", "A closed order's verified payment record is final");
    }
    if (paymentStatus === "PAID") {
      if (order.status === "CANCELLED") throw new ApiError(409, "ORDER_CLOSED", "A declined order cannot be marked paid");
      if (order.deliveryChargePending) {
        throw new ApiError(409, "DELIVERY_CHARGE_PENDING", "Confirm the delivery charge before marking this order paid");
      }
      if (order.priceConfirmationPending) {
        throw new ApiError(409, "PRICE_CONFIRMATION_PENDING", "Confirm the plant prices with the customer before marking this order paid");
      }
    }
    if(order.status==="CANCELLED")throw new ApiError(409,"ORDER_CHANGED","This order was just changed by someone else. Reload and try again");
    await updateLockedOrder(tx,id,{paymentStatus,...(paymentStatus==="PAID"?{paymentVerifiedAt:new Date(),paymentVerifiedBy:actor.name}:{paymentVerifiedAt:null,paymentVerifiedBy:null})});
    await insertAudit(tx,auditRow(actor,"order.payment",order,{from:order.paymentStatus,to:paymentStatus,...(paymentStatus==="PENDING"?{previousVerifiedAt:order.paymentVerifiedAt,previousVerifiedBy:order.paymentVerifiedBy}:{})}));
    await requestSheetSync(tx, id);
    return requireAdminOrder(id,tx);
  });
}

/** Archive changes workspace visibility only, never the financial or delivery status. */
export async function setOrderArchived(id: string, archived: boolean, actor: Actor) {
  return transaction(async tx => {
    const order = await readAdminOrder(id,tx,true);
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found");
    if (order.status !== "DELIVERED" || order.paymentStatus !== "PAID" || order.refundRequiredAt || order.deliveryChargePending) {
      throw new ApiError(409, "ORDER_NOT_ARCHIVABLE", "Only paid delivered orders with final delivery charges and no refund follow-up can be archived or restored");
    }
    if (Boolean(order.archivedAt) === archived) return order;
    const archivedAt = archived ? new Date() : null;
    await updateLockedOrder(tx,id,{archivedAt});
    await insertAudit(tx,auditRow(actor,archived?"order.archive":"order.unarchive",order,{from:order.archivedAt,to:archivedAt}));
    // Do not request a new Sheet row or email: the order's existing row, eligibility and jobs are unchanged.
    return requireAdminOrder(id,tx);
  });
}

export async function deleteOrder(id: string, actor: Actor) {
  await deleteOrders([id], actor);
}

export async function deleteOrders(ids:string[],actor:Actor,tab?:"CANCELLED"|"DELIVERED") {
  return transaction(async tx=>{
    const orders=await rows<OrderRow>('SELECT * FROM public."Order" WHERE "id"=ANY($1::text[]) ORDER BY "id" FOR UPDATE',[ids],tx);
    if(!tab&&orders.length!==ids.length)throw new ApiError(404,"ORDER_NOT_FOUND","One or more orders were not found");
    const protectedIds=await financiallyProtectedIds(orders.map(o=>o.id),tx);let deleted=0;
    for(const order of orders){
      if(protectedIds.has(order.id)||!isDeletable(order,tab)){if(tab)continue;throw new ApiError(409,"ORDER_NOT_DELETABLE","Only declined or completed orders without payment or accounting follow-up can be deleted");}
      await execute('DELETE FROM public."Order" WHERE "id"=$1',[order.id],tx);
      await insertAudit(tx,auditRow(actor,"order.delete",order,{status:order.status,paymentStatus:order.paymentStatus}));deleted++;
    }return deleted;
  },{attempts:3});
}

export async function dashboardStats() {
  const { start, end } = qatarDayRange();
  const stats=await first<{today:string;pending:string;confirmed:string;merchandise:string;delivery:string}>(`SELECT count(*) FILTER(WHERE "createdAt">=$1 AND "createdAt"<$2) AS today,count(*) FILTER(WHERE "status"='PENDING') AS pending,count(*) FILTER(WHERE "status"='CONFIRMED') AS confirmed,COALESCE(sum("subtotalQar") FILTER(WHERE "paymentStatus"='PENDING' AND "status"<>'CANCELLED'),0) AS merchandise,COALESCE(sum("deliveryFeeQar") FILTER(WHERE "paymentStatus"='PENDING' AND "status"<>'CANCELLED'),0) AS delivery FROM public."Order"`,[start,end]);
  if(!stats)throw new Error("Dashboard aggregate missing");
  const merchandise=safeDbInteger(stats.merchandise),delivery=safeDbInteger(stats.delivery);
  return {ordersToday:safeDbInteger(stats.today),pendingOrders:safeDbInteger(stats.pending),confirmedOrders:safeDbInteger(stats.confirmed),pendingPayoutsQar:safeDbInteger(merchandise+delivery),pendingMerchandiseQar:merchandise,pendingDeliveryQar:delivery};
}

export async function salesReport(from?: Date, to?: Date) {
  const orders=await attachLines(await rows<OrderRow>(`SELECT * FROM public."Order" WHERE "status"='DELIVERED' AND "priceConfirmationPending"=FALSE AND ($1::timestamp IS NULL OR "createdAt">=$1) AND ($2::timestamp IS NULL OR "createdAt"<$2) ORDER BY "id"`,[from??null,to??null]));

  // "revenue" figures are merchandise only, as they always were. Delivery charges and the totals customers actually
  // pay are reported beside them, never mixed in.
  const byDay = new Map<string, { orders: number; revenueQar: number; deliveryQar: number; totalQar: number }>();
  const sold = new Map<string, { name: string; quantity: number }>();
  let merchandiseQar = 0;
  let deliveryQar = 0;
  let paidRevenueQar = 0;
  let paidTotalQar = 0;

  for (const order of orders) {
    const total = order.subtotalQar + order.deliveryFeeQar;
    const day = qatarDateKey(order.createdAt);
    const current = byDay.get(day) ?? { orders: 0, revenueQar: 0, deliveryQar: 0, totalQar: 0 };
    current.orders += 1;
    current.revenueQar += order.subtotalQar;
    current.deliveryQar += order.deliveryFeeQar;
    current.totalQar += total;
    byDay.set(day, current);

    merchandiseQar += order.subtotalQar;
    deliveryQar += order.deliveryFeeQar;
    if (order.paymentStatus === "PAID") {
      paidRevenueQar += order.subtotalQar;
      paidTotalQar += total;
    }
    for (const item of order.items) {
      const previous = sold.get(item.productId);
      sold.set(item.productId, { name: previous?.name ?? item.productName, quantity: (previous?.quantity ?? 0) + item.quantity });
    }
  }

  const totalQar = merchandiseQar + deliveryQar;

  return {
    orders: orders.length,
    revenueQar: merchandiseQar,
    paidRevenueQar,
    unpaidRevenueQar: merchandiseQar - paidRevenueQar,
    merchandiseQar,
    deliveryQar,
    totalQar,
    paidTotalQar,
    unpaidTotalQar: totalQar - paidTotalQar,
    topItems: [...sold.entries()]
      .sort((a, b) => b[1].quantity - a[1].quantity || a[0].localeCompare(b[0]))
      .slice(0, 10)
      .map(([productId, item]) => ({ productId, ...item })),
    byDay: [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, values]) => ({ date, ...values })),
  };
}
