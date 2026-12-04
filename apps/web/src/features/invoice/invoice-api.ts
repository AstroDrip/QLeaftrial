import type { InvoiceOrder } from "../admin/AdminInvoicePage";
import { errorFromResponse } from "../../lib/api-error";

// Customers open their invoice with the token in the link the shop sent them.
type PublicInvoice = InvoiceOrder & { canSubmitTransferReference?: boolean; transferReferenceSubmitted?: boolean };

export async function fetchPublicInvoice(orderNumber: string, token: string): Promise<PublicInvoice> {
  const response = await fetch(`/api/v1/invoices/${encodeURIComponent(orderNumber)}?token=${encodeURIComponent(token)}`);
  if (!response.ok) throw await errorFromResponse(response);
  return response.json() as Promise<PublicInvoice>;
}

export async function submitTransferReference(orderNumber: string, token: string, reference: string) {
  const response = await fetch(`/api/v1/invoices/${encodeURIComponent(orderNumber)}/transfer-reference?token=${encodeURIComponent(token)}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reference }),
  });
  if (!response.ok) throw await errorFromResponse(response);
}
