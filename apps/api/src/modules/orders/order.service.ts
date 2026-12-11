import { createHash, randomInt } from "node:crypto";
import { prisma } from "../../lib/prisma.js";
import { ApiError } from "../../middleware/error-handler.js";
import { getStoreSettings } from "../admin/store-settings.service.js";
import { fawranRecipient } from "./fawran.js";
import type { AcceptEditedOrderInput, CreateOrderInput } from "./order.schemas.js";
import type { PrismaClient as SqlitePrismaClient } from "../../../generated/sqlite/index.js";
import type { OrderChange } from "./order-changes.js";
import { deliveryChargeToConfirm } from "../../lib/delivery.js";
import { isInQatar, municipalityAt, reverseGeocode } from "../../lib/geo/qatar.js";
import { isQatarContactPhone } from "./qatar-phone.js";
import { financiallyProtectedIds } from "./order-financial-history.js";
import { auditRow, type Actor } from "../admin/audit.js";
import { recordNotification, requestSheetSync } from "../notifications/outbox.js";

// Every order read returns its lines and, when there is one, its confirmed delivery location.
const ORDER_INCLUDE = { items: true, deliveryLocation: true } as const;
// Admin screens also see whether each order's notification emails were delivered.
const ADMIN_ORDER_INCLUDE = {
  ...ORDER_INCLUDE,
  notifications: {
    orderBy: { createdAt: "asc" },
    select: { id: true, eventType: true, status: true, attempts: true, lastErrorCode: true, sentAt: true, nextAttemptAt: true },
  },
} as const;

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

// Both generated clients expose the same application models; this removes the
// provider union from query method overloads without weakening query typing.
const db = prisma as unknown as SqlitePrismaClient;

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

function uniqueViolationOn(error: unknown, field: string): boolean {
  if (!error || typeof error !== "object" || (error as { code?: unknown }).code !== "P2002") return false;
  const target = (error as { meta?: { target?: unknown } }).meta?.target;
  const fields = Array.isArray(target) ? target.map(String) : typeof target === "string" ? [target] : [];
  // Some drivers only report the index name, so match that too.
  return fields.some((name) => name === field || name.includes(field)) ||
    String((error as { message?: unknown }).message ?? "").includes(field);
}

// PostgreSQL gave up on a transaction because of a clash with another one (a deadlock or a serialisation failure).
// Nothing was written, so the same request can safely run again.
function transientConflict(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  const detail = `${String(code ?? "")} ${String(message ?? "")} ${JSON.stringify((error as { meta?: unknown }).meta ?? {})}`;
  return code === "P2034" || /40P01|40001|deadlock detected|could not serialize/i.test(detail);
}

const TRANSIENT_ATTEMPTS = 3;

const ORDER_NUMBER_ATTEMPTS = 3;

export type CreatedOrder = Awaited<ReturnType<typeof insertOrder>>;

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
  const existing = await db.order.findUnique({ where: { idempotencyKey }, include: ORDER_INCLUDE });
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
  let transientFailures = 0;
  for (;;) {
    try {
      return { order: await insertOrder(input, idempotencyKey, fingerprint), replayed: false };
    } catch (error) {
      if (uniqueViolationOn(error, "idempotencyKey")) {
        const winner = await findOrderForKey(idempotencyKey, fingerprint);
        if (winner) return { order: winner, replayed: true };
      }
      if (uniqueViolationOn(error, "orderNumber") && ++numberClashes < ORDER_NUMBER_ATTEMPTS) continue;
      if (transientConflict(error) && ++transientFailures < TRANSIENT_ATTEMPTS) continue;
      throw error;
    }
  }
}

async function insertOrder(input: CreateOrderInput, idempotencyKey: string, fingerprint: string) {
  return db.$transaction(async (tx) => {
    const quantities = new Map<string, number>();
    for (const item of input.items) {
      quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
    }
    if ([...quantities.values()].some((quantity) => quantity > 100)) {
      throw new ApiError(400, "VALIDATION_ERROR", "Order at most 100 units per product");
    }

    // Prices, names and SKUs come from the database at this moment, never from the request; the order
    // items keep them as a snapshot so later price or name changes never rewrite an old order.
    const products = await tx.product.findMany({
      // A published product without a real price can never be bought.
      where: { id: { in: [...quantities.keys()] }, published: true, priceQar: { gt: 0 } },
      select: { id: true, name: true, sku: true, priceQar: true },
      orderBy: { id: "asc" },
    });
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
    }));

    const order = await tx.order.create({
      data: {
        orderNumber: orderNumber(),
        idempotencyKey,
        requestFingerprint: fingerprint,
        customerName: input.customerName,
        phone: input.phone,
        email: input.email,
        addressLine1: input.addressLine1,
        // With a confirmed pin, the order's area is the municipality the pin is in (so the two can never disagree).
        area: (input.deliveryLocation && municipalityAt(input.deliveryLocation.latitude, input.deliveryLocation.longitude)?.label) || input.area,
        deliveryNotes: input.deliveryNotes,
        paymentMethod: input.paymentMethod,
        transactionReference: input.transactionReference,
        subtotalQar: priced,
        // The owner confirms delivery charges for every new order. Zero is an unset fee,
        // not a free-delivery offer; the pending flag remains until an admin confirms it.
        deliveryFeeQar: 0,
        deliveryChargePending: deliveryChargeToConfirm(priced),
        // Saved in the same transaction as the order, so an order and its location are never separated.
        ...(input.deliveryLocation ? { deliveryLocation: { create: checkedLocation(input.deliveryLocation)! } } : {}),
        deliveryLocationManual: !input.deliveryLocation && input.deliveryLocationManual === true,
        items: { create: items },
      },
      include: ORDER_INCLUDE,
    });
    // The admin's new-order email is recorded with the order itself: both are saved or neither is.
    await recordNotification(tx, { orderId: order.id, eventType: "ORDER_CREATED", dedupeKey: `order-created:${order.id}` });
    // And its Google Sheet job (the sheet only lists completed, paid orders, so for now this has nothing to write).
    await requestSheetSync(tx, order.id);
    return order;
  });
}

export async function listOrders(includeArchived = false) {
  const orders = await db.order.findMany({ where: includeArchived ? {} : { archivedAt: null }, orderBy: { createdAt: "desc" }, include: ADMIN_ORDER_INCLUDE });
  const protectedIds = includeArchived ? new Set<string>() : await financiallyProtectedIds(orders.map(order => order.id));
  return orders.map(order => ({ ...order, hasFinancialHistory: protectedIds.has(order.id) }));
}

export async function updateOrderStatus(id: string, status: OrderStatusInput, actor: Actor, restore = false, keepPayment = false) {
  const persistedStatus = normalizeStatus(status);

  return db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id }, include: ADMIN_ORDER_INCLUDE });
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
      const orderable = await tx.product.count({
        where: { id: { in: order.items.map((item) => item.productId) }, published: true, priceQar: { gt: 0 } },
      });
      if (!order.items.length || orderable !== new Set(order.items.map((item) => item.productId)).size) {
        throw new ApiError(409, "PRODUCT_NOT_AVAILABLE", "Restore requires all plants to be published and priced");
      }
    }

    // The status is changed only if it is still what was just read. Two requests arriving together (a double tap,
    // two admins) cannot both win or produce duplicate state changes.
    const written = await tx.order.updateMany({
      where: { id, status: currentStatus, archivedAt: null, ...(restore ? { paymentStatus: order.paymentStatus, refundRequiredAt: order.refundRequiredAt, sheetSyncedAt: order.sheetSyncedAt } : {}) },
      data: { status: persistedStatus, ...(restore ? (keepPayment ? { refundRequiredAt: null } : { paymentStatus: "PENDING", transactionReference: null, paymentVerifiedAt: null, paymentVerifiedBy: null }) : {}) },
    });
    if (written.count !== 1) throw new ApiError(409, "ORDER_CHANGED", "This order was just changed by someone else. Reload and try again");

    let refundRequired = false;
    if (persistedStatus === "CANCELLED") {
      // The status write holds the row lock. Read payment again in case a confirmation won just before it.
      const latest = await tx.order.findUniqueOrThrow({ where: { id }, select: { paymentStatus: true } });
      refundRequired = latest.paymentStatus === "PAID";
      if (refundRequired) await tx.order.update({ where: { id }, data: { refundRequiredAt: new Date() } });
    }
    await tx.adminAuditLog.create({ data: auditRow(actor, "order.status", order, { from: currentStatus, to: persistedStatus, ...(currentStatus === "DELIVERED" ? { reopened: true, paymentRetained: order.paymentStatus === "PAID" } : {}), ...(restore ? { restored: true, ...(keepPayment ? { paymentRetained: true, refundFollowUp: "WITHDRAWN_ORDER_RESTORED", previousRefundRequiredAt: order.refundRequiredAt } : {}) } : {}), ...(refundRequired ? { refundFollowUp: "REQUIRED" } : {}) }) });
    await requestSheetSync(tx, id);
    return tx.order.findUniqueOrThrow({ where: { id }, include: ADMIN_ORDER_INCLUDE });
  });
}

export async function acceptEditedOrder(id: string, input: AcceptEditedOrderInput, actor: Actor) {
  return db.$transaction(async (tx: any) => {
    const order = await tx.order.findUnique({ where: { id }, include: ADMIN_ORDER_INCLUDE });
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found");
    if (order.status !== "PENDING") {
      throw new ApiError(409, "ORDER_NOT_PENDING", "Only pending orders can be edited before acceptance");
    }

    // Claim the order first: if another request has just accepted, declined or edited it, this one stops here
    // before any order lines are changed. (If a later check fails, the whole transaction, this claim included, is undone.)
    if (order.paymentStatus === "PAID") {
      throw new ApiError(409, "ORDER_PAYMENT_FINAL", "Use Accept without edits for a paid order");
    }
    const claimed = await tx.order.updateMany({
      where: { id, status: "PENDING", paymentStatus: { not: "PAID" } },
      data: { status: "CONFIRMED" },
    });
    if (claimed.count !== 1) throw new ApiError(409, "ORDER_CHANGED", "This order was just changed by someone else. Reload and try again");

    const editIds = input.items.map((item) => item.orderItemId);
    if (new Set(editIds).size !== editIds.length || input.items.length !== order.items.length) {
      throw new ApiError(400, "INVALID_ORDER_EDIT", "Every order line must be included exactly once");
    }

    const originalById = new Map<string, any>(order.items.map((item: any) => [item.id, item]));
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
    const products = await tx.product.findMany({
      where: { id: { in: targetIds } },
      select: { id: true, name: true, sku: true, priceQar: true, published: true },
    });
    if (products.length !== targetIds.length) {
      throw new ApiError(400, "PRODUCT_NOT_FOUND", "One or more replacement products are unavailable");
    }
    const productById = new Map<string, any>(products.map((product: any) => [product.id, product]));

    for (const edit of included) {
      const original = originalById.get(edit.orderItemId)!;
      const target = productById.get(edit.productId)!;
      if (edit.productId !== original.productId && (!target.published || target.priceQar <= 0)) {
        throw new ApiError(400, "PRODUCT_NOT_AVAILABLE", `${target.name} is not available for substitution`);
      }
    }

    const replacementLines = included.map((edit) => {
      const original = originalById.get(edit.orderItemId)!;
      const product = productById.get(edit.productId)!;
      const unitPriceQar = edit.productId === original.productId
        ? original.unitPriceQar
        : product.priceQar;
      return {
        productId: product.id,
        productName: edit.productId === original.productId ? original.productName : product.name,
        sku: edit.productId === original.productId ? original.sku : product.sku,
        unitPriceQar,
        quantity: edit.quantity,
      };
    });
    const subtotalQar = replacementLines.reduce(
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

    await tx.orderItem.deleteMany({ where: { orderId: id } });
    for (const line of replacementLines) {
      await tx.orderItem.create({ data: { orderId: id, ...line } });
    }

    await tx.adminAuditLog.create({
      data: auditRow(actor, "order.edit", order, {
        status: { from: "PENDING", to: "CONFIRMED" },
        subtotalQar: { from: order.subtotalQar, to: subtotalQar },
        changes: changes.length,
      }),
    });
    await requestSheetSync(tx, id);
    return tx.order.update({
      where: { id },
      data: {
        status: "CONFIRMED",
        subtotalQar,
        editSummary: changes.length ? JSON.stringify(changes) : null,
        // An edit can move the subtotal across the threshold; a charge an admin already confirmed is kept.
        ...(order.deliveryFeeConfirmedAt ? {} : { deliveryChargePending: deliveryChargeToConfirm(subtotalQar) }),
      },
      include: ADMIN_ORDER_INCLUDE,
    });
  });
}

// The admin enters the delivery charge agreed with the customer (0 is allowed). It is added to the invoice total.
// A charge can be corrected while the order is open; every confirmation or correction is recorded with the admin's
// name. Once the order is paid the charge is final: the customer has already paid a total that included it.
export async function confirmDeliveryFee(id: string, deliveryFeeQar: number, actor: Actor) {
  return db.$transaction(async (tx: any) => {
    const order = await tx.order.findUnique({
      where: { id },
      select: { id: true, orderNumber: true, status: true, paymentStatus: true, deliveryFeeQar: true, deliveryFeeConfirmedAt: true },
    });
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found");
    if (order.status === "CANCELLED") throw new ApiError(409, "ORDER_CLOSED", "A declined order cannot be changed");
    if (order.paymentStatus === "PAID") {
      throw new ApiError(409, "DELIVERY_FEE_FINAL", "This order is already paid, so its delivery charge can no longer be changed");
    }
    const previous: number | null = order.deliveryFeeConfirmedAt ? order.deliveryFeeQar : null;
    if (previous === deliveryFeeQar) return tx.order.findUnique({ where: { id }, include: ADMIN_ORDER_INCLUDE });

    // The conditions are repeated in the write itself, so a payment or a decline that lands at the same moment
    // cannot slip in between the check above and this update.
    const written = await tx.order.updateMany({
      where: { id, status: { not: "CANCELLED" }, paymentStatus: { not: "PAID" } },
      data: { deliveryFeeQar, deliveryChargePending: false, deliveryFeeConfirmedAt: new Date(), deliveryFeeConfirmedBy: actor.name },
    });
    if (written.count !== 1) throw new ApiError(409, "ORDER_CHANGED", "This order was just changed by someone else. Reload and try again");
    await tx.adminAuditLog.create({ data: auditRow(actor, "order.deliveryFee", order, { from: previous, to: deliveryFeeQar }) });
    await requestSheetSync(tx, id);
    return tx.order.findUnique({ where: { id }, include: ADMIN_ORDER_INCLUDE });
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
  return db.$transaction(async (tx: any) => {
    const order = await tx.order.findUnique({
      where: { id },
      select: { id: true, orderNumber: true, status: true, paymentMethod: true, paymentStatus: true, deliveryChargePending: true, subtotalQar: true, deliveryFeeQar: true, archivedAt: true, paymentVerifiedAt: true, paymentVerifiedBy: true },
    });
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found");
    if (order.paymentStatus === paymentStatus) return tx.order.findUnique({ where: { id }, include: ADMIN_ORDER_INCLUDE });
    if (order.archivedAt) throw new ApiError(409, "ORDER_ARCHIVED", "Unarchive this order before correcting payment");
    if (order.paymentStatus === "PAID" && order.status === "CANCELLED") {
      throw new ApiError(409, "ORDER_PAYMENT_FINAL", "A closed order's verified payment record is final");
    }
    if (paymentStatus === "PAID") {
      if (order.status === "CANCELLED") throw new ApiError(409, "ORDER_CLOSED", "A declined order cannot be marked paid");
      if (order.deliveryChargePending) {
        throw new ApiError(409, "DELIVERY_CHARGE_PENDING", "Confirm the delivery charge before marking this order paid");
      }
    }
    const written = await tx.order.updateMany({
      where: {
        id,
        paymentStatus: order.paymentStatus,
        archivedAt: null,
        ...(paymentStatus === "PAID"
          ? { status: { not: "CANCELLED" }, deliveryChargePending: false }
          : { status: { not: "CANCELLED" } }),
      },
      data: {
        paymentStatus,
        ...(paymentStatus === "PAID"
          ? { paymentVerifiedAt: new Date(), paymentVerifiedBy: actor.name }
          : { paymentVerifiedAt: null, paymentVerifiedBy: null }),
      }
    });
    if (written.count !== 1) throw new ApiError(409, "ORDER_CHANGED", "This order was just changed by someone else. Reload and try again");
    await tx.adminAuditLog.create({ data: auditRow(actor, "order.payment", order, { from: order.paymentStatus, to: paymentStatus, ...(paymentStatus === "PENDING" ? { previousVerifiedAt: order.paymentVerifiedAt, previousVerifiedBy: order.paymentVerifiedBy } : {}) }) });
    await requestSheetSync(tx, id);
    return tx.order.findUnique({ where: { id }, include: ADMIN_ORDER_INCLUDE });
  });
}

/** Archive changes workspace visibility only, never the financial or delivery status. */
export async function setOrderArchived(id: string, archived: boolean, actor: Actor) {
  return db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id }, include: ADMIN_ORDER_INCLUDE });
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found");
    if (order.status !== "DELIVERED" || order.paymentStatus !== "PAID" || order.refundRequiredAt || order.deliveryChargePending) {
      throw new ApiError(409, "ORDER_NOT_ARCHIVABLE", "Only paid delivered orders with final delivery charges and no refund follow-up can be archived or restored");
    }
    if (Boolean(order.archivedAt) === archived) return order;
    const archivedAt = archived ? new Date() : null;
    const written = await tx.order.updateMany({
      where: { id, status: "DELIVERED", paymentStatus: "PAID", refundRequiredAt: null, deliveryChargePending: false, archivedAt: order.archivedAt },
      data: { archivedAt },
    });
    if (written.count !== 1) throw new ApiError(409, "ORDER_CHANGED", "This order was just changed by someone else. Reload and try again");
    await tx.adminAuditLog.create({ data: auditRow(actor, archived ? "order.archive" : "order.unarchive", order, { from: order.archivedAt, to: archivedAt }) });
    // Do not request a new Sheet row or email: the order's existing row, eligibility and jobs are unchanged.
    return tx.order.findUniqueOrThrow({ where: { id }, include: ADMIN_ORDER_INCLUDE });
  });
}

export async function deleteOrder(id: string, actor: Actor) {
  await deleteOrders([id], actor);
}

export function deletableOrdersWhere(status?: "CANCELLED" | "DELIVERED") {
  return { status: status ?? { in: ["CANCELLED", "DELIVERED"] as ("CANCELLED" | "DELIVERED")[] },
    paymentStatus: { not: "PAID" as const }, paymentVerifiedAt: null, refundRequiredAt: null, sheetSyncedAt: null, archivedAt: null };
}

export async function deleteOrders(ids: string[], actor: Actor, tab?: "CANCELLED" | "DELIVERED") {
  return db.$transaction(async (transaction) => {
    const orders = await transaction.order.findMany({
      where: { id: { in: ids } },
      select: { id: true, orderNumber: true, status: true, paymentStatus: true, updatedAt: true },
    });
    if (!tab && orders.length !== ids.length) {
      throw new ApiError(404, "ORDER_NOT_FOUND", "One or more orders were not found");
    }
    const protectedIds = await financiallyProtectedIds(orders.map(order => order.id), transaction);
    let deleted = 0;
    for (const order of orders.sort((a, b) => a.id.localeCompare(b.id))) {
      const result = protectedIds.has(order.id) ? { count: 0 } : await transaction.order.deleteMany({ where: { ...deletableOrdersWhere(tab), id: order.id, updatedAt: order.updatedAt } });
      if (!result.count) {
        if (tab) continue;
        throw new ApiError(409, "ORDER_NOT_DELETABLE", "Only declined or completed orders without payment or accounting follow-up can be deleted");
      }
      await transaction.adminAuditLog.create({ data: auditRow(actor, "order.delete", order, { status: order.status, paymentStatus: order.paymentStatus }) });
      deleted++;
    }
    return deleted;
  });
}

export async function dashboardStats() {
  const { start, end } = qatarDayRange();
  const [ordersToday, pendingOrders, confirmedOrders, pending] = await Promise.all([
    db.order.count({ where: { createdAt: { gte: start, lt: end } } }),
    db.order.count({ where: { status: "PENDING" } }),
    db.order.count({ where: { status: "CONFIRMED" } }),
    db.order.aggregate({
      _sum: { subtotalQar: true, deliveryFeeQar: true },
      where: { paymentStatus: "PENDING", status: { not: "CANCELLED" } },
    }),
  ]);
  return {
    ordersToday,
    pendingOrders,
    confirmedOrders,
    // What is still to be collected: goods plus the delivery charges confirmed so far.
    pendingPayoutsQar: (pending._sum.subtotalQar ?? 0) + (pending._sum.deliveryFeeQar ?? 0),
    pendingMerchandiseQar: pending._sum.subtotalQar ?? 0,
    pendingDeliveryQar: pending._sum.deliveryFeeQar ?? 0,
  };
}

export async function salesReport(from?: Date, to?: Date) {
  const where = {
    status: "DELIVERED" as const,
    ...(from || to
      ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } }
      : {}),
  };
  const orders = await db.order.findMany({
    where,
    select: {
      subtotalQar: true,
      deliveryFeeQar: true,
      createdAt: true,
      paymentStatus: true,
      items: { select: { productId: true, productName: true, quantity: true } },
    },
  });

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

/** The order shape the admin lists show (shared with order-lists.ts). */
export const ADMIN_ORDER_INCLUDE_FOR_LISTS = ADMIN_ORDER_INCLUDE;
