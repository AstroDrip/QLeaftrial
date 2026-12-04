import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { adminApi, type AdminOrderItem } from "./admin-api";

export function OrderStock({ orderId, item, canAllocate, isArabic }: {
  orderId: string; item: AdminOrderItem; canAllocate: boolean; isArabic: boolean;
}) {
  const [received, setReceived] = useState("");
  const [reason, setReason] = useState("");
  const receiptId = useRef<string | null>(null);
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: () => adminApi.allocateOrderStock(orderId, {
      itemId: item.id, receivedQuantity: Number(received), receiptId: receiptId.current ??= crypto.randomUUID(),
      ...(reason.trim() ? { reason: reason.trim() } : {}),
    }),
    onSuccess: () => { setReceived(""); setReason(""); receiptId.current = null; },
    onSettled: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin", "orders"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "products"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] }),
      queryClient.invalidateQueries({ queryKey: ["catalogue"] }),
    ]),
  });
  const held = item.reservedQuantity ?? 0;
  const shortage = item.shortageQuantity ?? 0;
  const fulfilled = item.fulfilledQuantity ?? 0;
  return (
    <div className="admin-order-stock">
      {item.reservedQuantity !== undefined ? (
        <p>{isArabic ? `محجوز: ${held} · مطلوب توفيره: ${shortage} · تم تسليمه: ${fulfilled}` :
          `Reserved: ${held} · To source: ${shortage} · Fulfilled: ${fulfilled}`}</p>
      ) : null}
      {save.isError ? <p role="alert">{save.error.message}</p> : null}
      {canAllocate && shortage > 0 ? (
        <form onSubmit={(event) => { event.preventDefault(); if (!save.isPending) save.mutate(); }}>
          <label>{isArabic ? "كمية الاستلام" : "Stock received"}
            <input type="number" min="0" max="10000" step="1" value={received} placeholder="0" disabled={save.isPending}
              onChange={(event) => { receiptId.current = null; setReceived(event.target.value); }} />
          </label>
          <label>{isArabic ? "مرجع المورد (اختياري)" : "Supplier reference (optional)"}
            <input value={reason} maxLength={160} disabled={save.isPending}
              onChange={(event) => { receiptId.current = null; setReason(event.target.value); }} />
          </label>
          <button type="submit" className="primary-button primary-button--secondary" disabled={save.isPending}>
            {isArabic ? "تخصيص المخزون" : "Allocate stock"}
          </button>
        </form>
      ) : null}
    </div>
  );
}
