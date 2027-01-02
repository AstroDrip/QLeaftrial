export type DeliveryFeeConfirmationState = {
  deliveryChargePending?: boolean | null;
  deliveryFeeConfirmedAt?: Date | string | null;
};

/** New orders always need an explicit owner-confirmed delivery charge, independent of subtotal. */
export function newOrderRequiresDeliveryFeeConfirmation(_merchandiseSubtotalQar: number): boolean {
  return true;
}

/** A timestamp is the proof of confirmation; a stale false flag alone is never sufficient. */
export function deliveryFeeNeedsConfirmation(order: DeliveryFeeConfirmationState): boolean {
  return Boolean(order.deliveryChargePending) || !order.deliveryFeeConfirmedAt;
}
