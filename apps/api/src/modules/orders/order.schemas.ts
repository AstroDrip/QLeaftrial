import { z } from "zod";
import { QATAR_MUNICIPALITIES } from "../../lib/geo/qatar.js";

// The areas checkout offers, as the storefront sends them (English or Arabic label).
// QLeaves delivers anywhere in Qatar: the eight municipalities, as the storefront sends them (English or Arabic).
export const DELIVERY_AREAS: readonly string[] = QATAR_MUNICIPALITIES.flatMap((entry) => [entry.label, entry.labelAr, entry.osmName]);

const optionalText = (max: number) => z.string().trim().max(max).optional().transform((value) => (value ? value : undefined));

// The location the customer confirmed on the checkout map. The coordinates are re-checked on the server (inside
// Qatar, confirmed recently); the address text is the customer's choice and is never taken as proof of anything.
export const deliveryLocationSchema = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  formattedAddress: z.string().trim().min(3).max(300),
  source: z.enum(["gps", "search", "pin"]),
  precision: z.enum(["gps", "landmark", "street", "area", "pin"]),
  accuracyMeters: z.number().finite().nonnegative().max(100_000).optional(),
  // The neighbourhood: filled from the map, editable by the customer.
  area: optionalText(80),
  zone: optionalText(20),
  street: optionalText(80),
  building: optionalText(60),
  unit: optionalText(80),
  landmark: optionalText(160),
  provider: optionalText(40),
  providerRef: optionalText(60),
  confirmedAt: z.string().datetime(),
}).strict();

export const transferReferenceSchema = z.string().trim().min(1).max(120).regex(/^[\p{L}\p{N} ._/-]+$/u);

export const createOrderSchema = z.object({
  customerName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(5).max(40).refine((value) => {
    const digits = value.replace(/[^0-9٠-٩۰-۹]/g, "");
    return /^[+0-9٠-٩۰-۹ ()-]+$/.test(value) && digits.length >= 7 && digits.length <= 15;
  }, "Enter a valid phone number"),
  email: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? null : value),
    z.string().trim().email().max(200).nullable().optional(),
  ).transform((value) => value ?? null),
  addressLine1: z.string().trim().min(3).max(240),
  area: z.string().trim().refine((value) => DELIVERY_AREAS.includes(value), "Choose your municipality in Qatar"),
  deliveryNotes: z.string().trim().max(500).optional(),
  paymentMethod: z.enum(["COD", "FAWRAN"]),
  transactionReference: transferReferenceSchema.optional(),
  // Delivery is no longer priced. Older cached storefront pages may still send this; it is ignored.
  deliveryFeeQar: z.number().int().nonnegative().optional(),
  items: z.array(z.object({ productId: z.string().min(1), quantity: z.number().int().positive().max(100) })).min(1).max(50),
  deliveryLocation: deliveryLocationSchema.optional(),
  // True when the map or address search was unavailable and the customer could only write their address.
  deliveryLocationManual: z.boolean().optional(),
  // The merchandise subtotal the customer saw. If today's prices give a different one, the order is not placed and
  // the customer is shown the new prices (409 PRICE_CHANGED). Optional for older storefront pages.
  expectedSubtotalQar: z.number().int().nonnegative().max(10_000_000).optional(),
}).strict().refine((order) => !(order.deliveryLocation && order.deliveryLocationManual), {
  message: "Send either a confirmed location or a manual address, not both",
}).refine((order) => !order.transactionReference || order.paymentMethod === "FAWRAN", {
  message: "A transfer reference can only be supplied for Account Transfer",
});

export const updateOrderStatusSchema = z.object({
  // Accept Semi's vocabulary while retaining QLeaves' persisted enum.
  status: z.enum(["PENDING", "CONFIRMED", "DELIVERED", "CANCELLED", "pending", "accepted", "declined", "completed"]),
}).strict();

// The delivery charge agreed with the customer, in whole QAR like every other price (0 allowed).
export const confirmDeliveryFeeSchema = z.object({
  deliveryFeeQar: z.number().int().nonnegative().max(1000),
}).strict();

export const updatePaymentStatusSchema = z.object({
  paymentStatus: z.enum(["PAID", "PENDING"]),
}).strict();

export const acceptEditedOrderSchema = z.object({
  items: z.array(z.object({
    orderItemId: z.string().trim().min(1),
    included: z.boolean(),
    productId: z.string().trim().min(1),
    quantity: z.number().int().positive().max(100),
  }).strict()).min(1).max(50),
}).strict();

export const confirmPricesSchema = z.object({
  items: z.array(z.object({
    orderItemId: z.string().trim().min(1),
    unitPriceQar: z.number().int().positive().max(1_000_000),
  }).strict()).min(1).max(50),
}).strict();
export type ConfirmPricesInput = z.infer<typeof confirmPricesSchema>;

export const deleteOrdersSchema = z.object({
  ids: z.array(z.string().trim().min(1)).min(1).max(100),
}).strict().refine((value) => new Set(value.ids).size === value.ids.length, {
  message: "Order IDs must be unique",
  path: ["ids"],
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type AcceptEditedOrderInput = z.infer<typeof acceptEditedOrderSchema>;

export const bulkDeleteOrdersSchema = z.object({
  ids: z.array(z.string().trim().min(1)).min(1).max(100),
}).strict();

export type BulkDeleteOrdersInput = z.infer<typeof bulkDeleteOrdersSchema>;
