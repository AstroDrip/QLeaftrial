// Delivery is available across Qatar. The owner confirms the charge for every new order.
// Keep the argument for existing API callers; merchandise value never determines a delivery fee.
export function deliveryChargeToConfirm(_merchandiseSubtotalQar: number): boolean {
  return true;
}
