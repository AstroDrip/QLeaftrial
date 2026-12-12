import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { LocalizedLink as Link } from "../../app/localized-links";
import { useSiteLanguage } from "../../app/providers";
import { Seo } from "../../components/Seo";
import { InvoiceDocument } from "../admin/AdminInvoicePage";
import { fetchPublicInvoice, submitTransferReference } from "./invoice-api";
import "../admin/invoice.css";

const copy = {
  en: { loading: "Loading your invoice…", missing: "This invoice link is not valid. Please contact QLeaves on WhatsApp.", print: "Print / save as PDF", home: "Back to QLeaves", title: "Your invoice" },
  ar: { loading: "جارٍ تحميل فاتورتك…", missing: "رابط الفاتورة غير صالح. يُرجى التواصل مع QLeaves عبر واتساب.", print: "طباعة / حفظ PDF", home: "العودة إلى QLeaves", title: "فاتورتك" },
};

export function PublicInvoicePage() {
  const { orderNumber = "" } = useParams();
  const [search] = useSearchParams();
  const token = search.get("token") ?? "";
  const { language } = useSiteLanguage();
  const t = copy[language];
  const isArabic = language === "ar";
  const [reference, setReference] = useState("");
  const invoice = useQuery({
    queryKey: ["public-invoice", orderNumber, token],
    queryFn: () => fetchPublicInvoice(orderNumber, token),
    enabled: Boolean(orderNumber && token),
    retry: false,
    staleTime: 60_000,
  });
  const transfer = useMutation({
    mutationFn: () => submitTransferReference(orderNumber, token, reference),
    onSuccess: () => { setReference(""); void invoice.refetch(); },
  });

  return (
    <section className="page-shell invoice-public" data-testid="public-invoice-page">
      <Seo title={t.title} description="QLeaves invoice" path={`/invoice/${orderNumber}`} noIndex />
      <div className="invoice-toolbar">
        <Link to="/" className="primary-button primary-button--secondary">{t.home}</Link>
        {invoice.data ? <button type="button" className="primary-button" onClick={() => window.print()}>{t.print}</button> : null}
      </div>
      {invoice.isPending && token ? <p role="status">{t.loading}</p> : null}
      {invoice.isError || !token ? <p role="alert">{t.missing}</p> : null}
      {invoice.data ? <InvoiceDocument order={invoice.data} language={language} /> : null}
      {invoice.data?.canSubmitTransferReference && !transfer.isSuccess ? (
        <form className="invoice-toolbar" onSubmit={(event) => { event.preventDefault(); transfer.mutate(); }}>
          <label>{isArabic ? "مرجع التحويل البنكي" : "Account Transfer reference"}
            <input value={reference} onChange={(event) => setReference(event.target.value)} required maxLength={120} disabled={transfer.isPending} />
          </label>
          <button type="submit" className="primary-button" disabled={transfer.isPending}>{isArabic ? "إرسال المرجع" : "Submit reference"}</button>
        </form>
      ) : null}
      {transfer.isError ? <p role="alert">{isArabic ? "تعذر إرسال المرجع. يرجى التواصل مع المتجر." : "Could not submit the reference. Please contact the shop."}</p> : null}
      {transfer.isSuccess || (invoice.data?.transferReferenceSubmitted && invoice.data.paymentStatus === "PENDING") ? (
        <p role="status">{isArabic ? "تم إرسال المرجع. الدفع بانتظار التحقق." : "Reference submitted. Payment is pending verification."}</p>
      ) : null}
    </section>
  );
}
