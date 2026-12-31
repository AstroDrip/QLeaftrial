// Free delivery is based on the server-calculated merchandise subtotal, before delivery fees.
export const FREE_DELIVERY_THRESHOLD_QAR = 150;

export function deliveryChargeToConfirm(merchandiseSubtotalQar: number): boolean {
  return merchandiseSubtotalQar < FREE_DELIVERY_THRESHOLD_QAR;
}
