import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSiteLanguage } from "../../app/providers";
import { SHOP_SPACES } from "../../../../api/src/lib/shop-spaces";
import { blogRequest } from "../blog/blog-api";

export function ProductSpacesEditor({ productId }: { productId: string }) {
  const { isArabic } = useSiteLanguage();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const query = useQuery({ queryKey: ["admin", "product-spaces", productId], queryFn: () => blogRequest<{ spaces: string[] }>(`/admin/product-spaces/${productId}`), enabled: open });
  const selected = draft ?? query.data?.spaces ?? [];
  async function save() {
    setBusy(true); setMessage("");
    try {
      const result = await blogRequest<{ spaces: string[] }>(`/admin/product-spaces/${productId}`, { method: "PUT", body: JSON.stringify({ spaces: selected }) });
      client.setQueryData(["admin", "product-spaces", productId], result); setDraft(null);
      await client.invalidateQueries({ queryKey: ["products"] });
      await client.invalidateQueries({ queryKey: ["catalogue"] });
      setMessage(isArabic ? "تم الحفظ" : "Saved");
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : "Could not save"); } finally { setBusy(false); }
  }
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{isArabic ? "تسوق حسب المساحة" : "Shop by Space"}</summary>
    {open ? <><p>{isArabic ? "اختر فقط المساحات المناسبة وفق معلومات المنتج المؤكدة." : "Assign only spaces supported by verified product information."}</p>
      {query.isError ? <p role="alert">{isArabic ? "تعذر تحميل التصنيفات." : "Classifications could not be loaded."}</p> : null}
      <fieldset disabled={query.isPending || query.isError || busy}><legend>{isArabic ? "المساحات المناسبة" : "Suitable spaces"}</legend>{SHOP_SPACES.map(space => <label key={space.key}><input type="checkbox" checked={selected.includes(space.key)} onChange={event => setDraft(event.target.checked ? [...selected, space.key] : selected.filter(key => key !== space.key))} />{isArabic ? space.ar : space.en}</label>)}<button type="button" onClick={() => void save()}>{isArabic ? "حفظ المساحات" : "Save spaces"}</button></fieldset>
      {message ? <p role="status">{message}</p> : null}
    </> : null}
  </details>;
}
