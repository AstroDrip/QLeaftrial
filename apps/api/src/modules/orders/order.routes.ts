import { Router } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth/auth.middleware.js";
import { ApiError } from "../../middleware/error-handler.js";
import {
  acceptEditedOrderSchema,
  bulkDeleteOrdersSchema,
  createOrderSchema,
  deleteOrdersSchema,
  updateOrderStatusSchema,
  updatePaymentStatusSchema, confirmDeliveryFeeSchema, confirmPricesSchema,
} from "./order.schemas.js";
import {
  acceptEditedOrder,
  editDeclinedOrder,
  createOrder,
  dashboardStats,
  deleteOrder,
  deleteOrders,
  listOrders,
  salesReport,
  setOrderArchived,
  updateOrderStatus,
  updatePaymentStatus, confirmDeliveryFee, confirmPrices, findOrderForKey, requestFingerprint,
} from "./order.service.js";
import { consumeOrderAttempt, consumeOrderReplay } from "./order-rate-limit.js";
import { toAdminOrder, toPublicOrder } from "./order-view.js";
import type { Response } from "express";
import { actorFrom, listAudit } from "../admin/audit.js";
import { deliverForOrder, processOutbox } from "../notifications/outbox.js";
import { afterResponse } from "../../lib/after-response.js";
import { getAdminOrder, invoicePageSchema, listInvoicesPage, listOrdersPage, orderIdsInTab, orderPageSchema } from "./order-lists.js";
import { adminReviewLink } from "../reviews/review-invitations.service.js";

export const orderRouter = Router();

function qatarDateBoundary(value: unknown): Date | undefined {
  if (typeof value !== "string") return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Invalid sales report dates");
  }
  const parsed = new Date(`${value}T00:00:00+03:00`);
  if (Number.isNaN(parsed.getTime())) {
    throw new ApiError(400, "VALIDATION_ERROR", "Invalid sales report dates");
  }
  return parsed;
}

const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{16,80}$/;

function tooManyAttempts(res: Response, retryAfterSeconds: number) {
  res.setHeader("Retry-After", String(retryAfterSeconds));
  res.status(429).json({ error: { code: "TOO_MANY_ORDER_ATTEMPTS", message: "Too many order attempts. Please try again later." } });
}

// Every order carries an idempotency key (the storefront keeps it with the order on the customer's device). The
// same key with the same request returns the order already saved, however often it is sent; the same key with a
// different request is refused. Recovering an existing order does not count towards the limit on new orders, so a
// customer whose connection dropped is never locked out of their own confirmation.
orderRouter.post("/orders", async (req, res) => {
  const key = req.get("Idempotency-Key");
  if (!key || !IDEMPOTENCY_KEY.test(key)) {
    throw new ApiError(400, "IDEMPOTENCY_KEY_REQUIRED", "This order request is missing its reference. Please reload the page and try again");
  }
  const parsed = createOrderSchema.safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid order details");
  const fingerprint = requestFingerprint(parsed.data);
  const client = req.ip || req.socket.remoteAddress || "unknown";
  res.setHeader("Cache-Control", "no-store");

  const existing = await findOrderForKey(key, fingerprint);
  if (existing) {
    const replay = await consumeOrderReplay(client);
    if (replay.limited) return tooManyAttempts(res, replay.retryAfterSeconds);
    res.setHeader("Idempotent-Replayed", "true");
    return res.status(200).json(toPublicOrder(existing));
  }

  const attempt = await consumeOrderAttempt(client);
  if (attempt.limited) return tooManyAttempts(res, attempt.retryAfterSeconds);
  const { order, replayed } = await createOrder(parsed.data, key, fingerprint);
  // The order is committed: the customer gets their confirmation now. The shop's email and the sheet were recorded in
  // the same transaction; they start right after this answer and the scheduled worker finishes anything left, so a
  // slow or failing email provider or Google never delays or fails the order.
  if (replayed) res.setHeader("Idempotent-Replayed", "true");
  res.status(replayed ? 200 : 201).json(toPublicOrder(order));
  if (!replayed) afterResponse("order-created", () => deliverForOrder(order.id));
});

orderRouter.use("/admin/orders", requireAdmin);

orderRouter.get("/admin/orders", async (req, res) => {
  // An admin is looking: a good moment to catch up on emails and sheet rows that are due (after the answer).
  afterResponse("admin-sweep", () => processOutbox({ limit: 5, budgetMs: 15_000 }));
  res.setHeader("Cache-Control", "no-store");
  // With ?page=… one page of one status tab, searchable and sortable, with every tab's count; without it all orders.
  if (req.query.page === undefined) return void res.json({ items: (await listOrders()).map(toAdminOrder) });
  const parsed = orderPageSchema.safeParse(req.query);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid list request");
  const page = await listOrdersPage(parsed.data);
  res.json({ ...page, items: page.items.map((order) => toAdminOrder(order as Parameters<typeof toAdminOrder>[0])) });
});

orderRouter.get("/admin/invoices", requireAdmin, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const parsed = invoicePageSchema.safeParse({ page: 1, ...req.query });
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid list request");
  const page = await listInvoicesPage(parsed.data);
  res.json({ ...page, items: page.items.map((order: unknown) => toAdminOrder(order as Parameters<typeof toAdminOrder>[0])) });
});

// "Clear" on the declined or completed tab: every order in it, not only the page on screen.
orderRouter.post("/admin/orders/clear-tab", async (req, res) => {
  const tab = req.body?.tab;
  if (tab !== "CANCELLED" && tab !== "DELIVERED") throw new ApiError(400, "VALIDATION_ERROR", "Only declined or completed orders can be cleared");
  const ids = await orderIdsInTab(tab);
  if (req.body?.expectedCount !== undefined && req.body.expectedCount !== ids.length) {
    throw new ApiError(409, "ORDER_COUNT_CHANGED", "The eligible order count has changed. Confirm the new count before clearing");
  }
  let deleted = 0;
  for (let index = 0; index < ids.length; index += 100) deleted += await deleteOrders(ids.slice(index, index + 100), actorFrom(res.locals), tab);
  res.json({ deleted });
});

orderRouter.get("/admin/orders/clear-count", async (req, res) => {
  const tab = req.query.tab;
  if (tab !== "CANCELLED" && tab !== "DELIVERED") throw new ApiError(400, "VALIDATION_ERROR", "Unknown order tab");
  res.setHeader("Cache-Control", "no-store");
  res.json({ count: (await orderIdsInTab(tab)).length });
});

orderRouter.get("/admin/orders/:id", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(toAdminOrder(await getAdminOrder(req.params.id)));
});

orderRouter.delete("/admin/orders", async (req, res) => {
  const parsed = deleteOrdersSchema.safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid order selection");
  await deleteOrders(parsed.data.ids, actorFrom(res.locals));
  res.status(204).end();
});

orderRouter.patch("/admin/orders/:id/status", async (req, res) => {
  const parsed = updateOrderStatusSchema.safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid order status");
  const order = await updateOrderStatus(req.params.id, parsed.data.status, actorFrom(res.locals));
  res.json(toAdminOrder(order));
  afterResponse("order-changed", () => deliverForOrder(order.id));
});

orderRouter.patch("/admin/orders/:id/archive", async (req, res) => {
  const parsed = z.object({ archived: z.boolean() }).strict().safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid archive request");
  const order = await setOrderArchived(req.params.id, parsed.data.archived, actorFrom(res.locals));
  res.setHeader("Cache-Control", "no-store");
  res.json(toAdminOrder(order));
});

orderRouter.post("/admin/orders/:id/restore", async (req, res) => {
  const parsed = z.object({ keepPayment: z.boolean().optional() }).strict().safeParse(req.body ?? {});
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid restore options");
  const order = await updateOrderStatus(req.params.id, "PENDING", actorFrom(res.locals), true, parsed.data.keepPayment === true);
  res.setHeader("Cache-Control", "no-store");
  res.json(toAdminOrder(order));
});

orderRouter.post("/admin/orders/:id/accept-edited", async (req, res) => {
  const parsed = acceptEditedOrderSchema.safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid edited order");
  const order = await acceptEditedOrder(req.params.id, parsed.data, actorFrom(res.locals));
  res.json(toAdminOrder(order));
  afterResponse("order-changed", () => deliverForOrder(order.id));
});

orderRouter.post("/admin/orders/:id/edit-declined", async (req, res) => {
  const parsed = acceptEditedOrderSchema.safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid edited order");
  const order = await editDeclinedOrder(req.params.id, parsed.data, actorFrom(res.locals));
  res.json(toAdminOrder(order));
});

orderRouter.patch("/admin/orders/:id/delivery-fee", async (req, res) => {
  const parsed = confirmDeliveryFeeSchema.safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Enter the delivery charge in whole QAR");
  const order = await confirmDeliveryFee(req.params.id, parsed.data.deliveryFeeQar, actorFrom(res.locals));
  res.json(toAdminOrder(order));
  afterResponse("order-changed", () => deliverForOrder(order.id));
});

orderRouter.post("/admin/orders/:id/review-link", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(await adminReviewLink(req.params.id));
});

orderRouter.patch("/admin/orders/:id/prices", async (req, res) => {
  const parsed = confirmPricesSchema.safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Enter each agreed price in whole QAR");
  const order = await confirmPrices(req.params.id, parsed.data.items, actorFrom(res.locals));
  res.json(toAdminOrder(order));
  afterResponse("order-changed", () => deliverForOrder(order.id));
});

orderRouter.patch("/admin/orders/:id/payment", async (req, res) => {
  const parsed = updatePaymentStatusSchema.safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid payment status");
  const order = await updatePaymentStatus(req.params.id, parsed.data.paymentStatus, actorFrom(res.locals));
  res.json(toAdminOrder(order));
  afterResponse("order-changed", () => deliverForOrder(order.id));
});

orderRouter.post("/admin/orders/bulk-delete", async (req, res) => {
  const parsed = bulkDeleteOrdersSchema.safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid order selection");
  await deleteOrders(parsed.data.ids, actorFrom(res.locals));
  res.json({ deleted: parsed.data.ids.length });
});

orderRouter.delete("/admin/orders/:id", async (req, res) => {
  await deleteOrder(req.params.id, actorFrom(res.locals));
  res.status(204).end();
});

// Who changed an order's status, payment or delivery charge, oldest first. Optionally for one order number.
orderRouter.get("/admin/audit", requireAdmin, async (req, res) => {
  const orderNumber = typeof req.query.orderNumber === "string" && /^[A-Za-z0-9-]{1,40}$/.test(req.query.orderNumber) ? req.query.orderNumber : undefined;
  if (req.query.orderNumber !== undefined && !orderNumber) throw new ApiError(400, "VALIDATION_ERROR", "Invalid order number");
  res.setHeader("Cache-Control", "no-store");
  res.json({ items: await listAudit({ orderNumber }) });
});

orderRouter.get("/admin/dashboard", requireAdmin, async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(await dashboardStats());
});

orderRouter.get("/admin/sales", requireAdmin, async (req, res) => {
  const from = qatarDateBoundary(req.query.from);
  const to = qatarDateBoundary(req.query.to);
  if (from && to && from >= to) {
    throw new ApiError(400, "VALIDATION_ERROR", "Sales report end date must be after start date");
  }
  res.setHeader("Cache-Control", "no-store");
  res.json(await salesReport(from, to));
});
