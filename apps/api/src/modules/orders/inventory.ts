import type { Prisma } from "../../../generated/sqlite/index.js";
import { ApiError } from "../../middleware/error-handler.js";
import type { Actor } from "../admin/audit.js";

type Transaction = Prisma.TransactionClient;
type Movement = { id?: string; kind: string; reason: string; orderId?: string; actor: Actor };

/** Compare the free count in the write so concurrent transactions cannot allocate the same units. */
async function changeFreeStock(tx: Transaction, productId: string, target: (free: number) => number, movement: Movement) {
  await tx.inventory.upsert({ where: { productId }, create: { productId, quantity: 0 }, update: {} });
  for (let attempt = 0; attempt < 8; attempt++) {
    const { quantity: before } = await tx.inventory.findUniqueOrThrow({ where: { productId }, select: { quantity: true } });
    const after = target(before);
    if (after === before) return 0;
    if (after < 0 || after > 2_147_483_647) throw new ApiError(400, "INVALID_STOCK", "Invalid inventory total");
    const changed = await tx.inventory.updateMany({ where: { productId, quantity: before }, data: { quantity: after } });
    if (!changed.count) continue;
    await tx.inventoryMovement.create({
      data: {
        id: movement.id, productId, orderId: movement.orderId, kind: movement.kind, reason: movement.reason,
        before, after, quantity: after - before, adminUserId: movement.actor.id, adminName: movement.actor.name,
      },
    });
    return after - before;
  }
  throw new ApiError(409, "STOCK_CHANGED", "Stock changed while this action was being saved. Please try again");
}

export function setAvailableStock(tx: Transaction, productId: string, quantity: number, actor: Actor, kind = "CORRECTION") {
  return changeFreeStock(tx, productId, () => quantity, { kind, reason: "Admin stock entry", actor });
}

export function receiveStock(tx: Transaction, productId: string, quantity: number, actor: Actor, reason: string, orderId: string, id: string) {
  return changeFreeStock(tx, productId, (free) => free + quantity, { id, kind: "RECEIPT", reason, actor, orderId });
}

export async function reconcileReservation(tx: Transaction, orderId: string, productId: string, held: number, requested: number, actor: Actor) {
  const release = requested < held;
  const delta = await changeFreeStock(
    tx, productId, (free) => free + held - Math.min(requested, held + free),
    { kind: release ? "RELEASE" : "RESERVATION", reason: release ? "Order reservation released" : "Stock allocated to order", orderId, actor },
  );
  return held - delta;
}

export async function recordFulfilment(tx: Transaction, orderId: string, productId: string, quantity: number, actor: Actor) {
  const stock = await tx.inventory.findUniqueOrThrow({ where: { productId }, select: { quantity: true } });
  await tx.inventoryMovement.create({
    data: {
      orderId, productId, kind: "FULFILMENT", reason: "Reserved units delivered",
      before: stock.quantity, after: stock.quantity, quantity,
      adminUserId: actor.id, adminName: actor.name,
    },
  });
}
