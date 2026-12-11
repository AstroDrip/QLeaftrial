import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSiteLanguage } from "../../app/providers";
import { SHOP_CATEGORIES } from "../catalog/shop-categories";
import { isAssignableCategory } from "../../../../api/src/lib/category-hierarchy";
import { blogRequest } from "../blog/blog-api";

type Assignment = { slug: string; ownerPriority: boolean; sortOrder: number; reviewRequired?: boolean; reviewNote?: string | null };
export function ProductCategoryEditor({ productId, label }: { productId: string; label?: string }) {
  const { isArabic } = useSiteLanguage();
  const client = useQueryClient();
  const disclosure = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Assignment | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const key = ["admin", "product-category", productId];
  const query = useQuery({ queryKey: key, queryFn: () => blogRequest<Assignment | null>(`/admin/product-category/${productId}`), enabled: open });
  const value = draft ?? query.data ?? { slug: "", ownerPriority: false, sortOrder: 10000 };
  const change = (patch: Partial<Assignment>) => setDraft({ ...value, ...patch });
  async function save() {
    setBusy(true); setMessage("");
    try {
      await blogRequest(`/admin/product-category/${productId}`, { method: "PUT", body: JSON.stringify({ slug: value.slug, ownerPriority: value.ownerPriority, sortOrder: value.sortOrder }) });
      await Promise.all([client.invalidateQueries({ queryKey: key }), client.invalidateQueries({ queryKey: ["admin"] }), client.invalidateQueries({ queryKey: ["products"] }), client.invalidateQueries({ queryKey: ["catalogue"] }), client.invalidateQueries({ queryKey: ["catalog-filters"] })]);
      setDraft(null); setMessage(isArabic ? "تم الحفظ" : "Saved");
      if (disclosure.current) { disclosure.current.open = false; disclosure.current.querySelector("summary")?.focus(); }
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not save"); } finally { setBusy(false); }
  }
  return <details ref={disclosure} className="admin-product-category-quick" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{label ?? (isArabic ? "التصنيف وترتيب العرض" : "Category and display order")}</summary>
    {open ? <>
      {query.isError ? <p role="alert">{isArabic ? "تعذر تحميل التصنيف" : "Could not load category"}</p> : null}
      <fieldset disabled={query.isPending || query.isError || busy}>
        <legend>{isArabic ? "تصنيف واحد لكل منتج" : "One category per product"}</legend>
        <label>{isArabic ? "التصنيف" : "Category"}<select value={value.slug} onChange={event => change({ slug: event.target.value })}>
          <option value="">{isArabic ? "اختر تصنيفاً" : "Choose a category"}</option>
          {SHOP_CATEGORIES.filter(category => isAssignableCategory(category.key)).map(category => <option key={category.key} value={category.key}>{category.parent ? `${isArabic ? SHOP_CATEGORIES.find(parent => parent.key === category.parent)?.ar : SHOP_CATEGORIES.find(parent => parent.key === category.parent)?.en} / ` : ""}{isArabic ? category.ar : category.en}</option>)}
        </select></label>
        <details className="admin-product-category-advanced"><summary>{isArabic ? "ترتيب العرض" : "Display order & priority"}</summary>
        <label><input type="checkbox" checked={value.ownerPriority} onChange={event => change({ ownerPriority: event.target.checked })} />{isArabic ? "أولوية قائمة المالك" : "Owner-list priority"}</label>
        <label>{isArabic ? "ترتيب العرض" : "Display order"}<input type="number" min={0} max={2147483647} step={1} value={value.sortOrder} onChange={event => change({ sortOrder: Number(event.target.value) })} /></label>
        <p>{isArabic ? "الأولوية مستقلة عن اختيار المنتجات المميزة." : "This priority is separate from Featured."}</p>
        </details>
        <button type="button" disabled={!value.slug || !Number.isInteger(value.sortOrder) || value.sortOrder < 0} onClick={() => void save()}>{isArabic ? "حفظ التصنيف" : "Save category"}</button>
      </fieldset>
      {query.data?.reviewRequired ? <p role="note">{isArabic ? "يحتاج إلى تأكيد المالك: " : "Owner confirmation needed: "}{query.data.reviewNote}</p> : null}
      {message ? <p role="status">{message}</p> : null}
    </> : null}
  </details>;
}
