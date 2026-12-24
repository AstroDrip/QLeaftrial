import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSiteLanguage } from "../../app/providers";
import { SHOP_CATEGORIES } from "../catalog/shop-categories";
import { isAssignableCategory } from "../../../../api/src/lib/category-hierarchy";
import { blogRequest } from "../blog/blog-api";
import { friendlyError } from "../../lib/friendly-error";
import { updateCachedLists } from "./admin-list";
import type { AdminProduct } from "./admin-api";

type Assignment = { slug: string; ownerPriority: boolean; sortOrder: number; reviewRequired?: boolean; reviewNote?: string | null };
export function ProductCategoryEditor({ productId, label, sortOrder, ownerPriority, onDirtyChange }: { productId: string; label?: string; sortOrder?: number | null; ownerPriority?: boolean | null; onDirtyChange?: (dirty: boolean) => void }) {
  const { isArabic } = useSiteLanguage();
  const client = useQueryClient();
  const disclosure = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Assignment | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const key = ["admin", "product-category", productId];
  const query = useQuery({ queryKey: key, queryFn: () => blogRequest<Assignment | null>(`/admin/product-category/${productId}`), enabled: open });
  const value = draft ?? query.data ?? { slug: "", ownerPriority: false, sortOrder: 0 };
  const stored = query.data ?? { slug: "", ownerPriority: false, sortOrder: 0 };
  const dirty = draft !== null && (draft.slug !== stored.slug || draft.ownerPriority !== stored.ownerPriority || draft.sortOrder !== stored.sortOrder);
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  const change = (patch: Partial<Assignment>) => { setMessage(""); setFailed(false); setDraft({ ...value, ...patch }); };
  async function save() {
    if (busy) return;
    setBusy(true); setMessage(""); setFailed(false);
    try {
      await blogRequest(`/admin/product-category/${productId}`, { method: "PUT", body: JSON.stringify({ slug: value.slug, ownerPriority: value.ownerPriority, sortOrder: value.sortOrder }) });
      client.setQueryData<Assignment>(key, value);
      updateCachedLists<AdminProduct>(client, ["admin", "products"], items => items.map(item => item.id === productId ? { ...item, assignedCategory: value.slug, categorySortOrder: value.sortOrder, categoryOwnerPriority: value.ownerPriority } : item));
      void Promise.all([client.invalidateQueries({ queryKey: ["admin", "products"] }), client.invalidateQueries({ queryKey: ["products"] }), client.invalidateQueries({ queryKey: ["product"] }), client.invalidateQueries({ queryKey: ["catalogue"] }), client.invalidateQueries({ queryKey: ["catalog-filters"] })]);
      setDraft(null); setMessage(isArabic ? "تم حفظ التصنيف والترتيب" : "Category and order saved");
      if (disclosure.current) { disclosure.current.open = false; disclosure.current.querySelector("summary")?.focus(); }
    } catch (error) { setFailed(true); setMessage(friendlyError(error, isArabic ? "ar" : "en")); } finally { setBusy(false); }
  }
  return <><details ref={disclosure} className="admin-product-category-quick" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>
      <span className="admin-category-pill"><bdi>{label ?? (isArabic ? "التصنيف وترتيب العرض" : "Category and display order")}</bdi></span>
      {sortOrder != null ? <span className="admin-priority-summary" title={`${isArabic ? "الترتيب: " : "Order: "}${sortOrder}${ownerPriority && sortOrder > 0 ? (isArabic ? " · أولوية المالك" : " · Owner priority") : ""}`}>
        <span aria-hidden="true">{sortOrder === 0 ? (isArabic ? "تلقائي" : "Auto") : `#${sortOrder}`}{ownerPriority && sortOrder > 0 ? <span className="admin-priority-star"> ★</span> : null}</span>
        <span className="sr-only">{isArabic ? "الترتيب: " : "Order: "}{sortOrder === 0 ? (isArabic ? "تلقائي (0)" : "Auto (0)") : sortOrder}{ownerPriority && sortOrder > 0 ? (isArabic ? " · أولوية المالك" : " · Owner priority") : ""}</span>
      </span> : null}
    </summary>
    {open ? <>
      {query.isError ? <p role="alert">{isArabic ? "تعذر تحميل التصنيف" : "Could not load category"}</p> : null}
      <fieldset disabled={query.isPending || query.isError || busy}>
        <legend>{isArabic ? "تصنيف واحد لكل منتج" : "One category per product"}</legend>
        <label>{isArabic ? "التصنيف" : "Category"}<select value={value.slug} onChange={event => change({ slug: event.target.value })}>
          <option value="">{isArabic ? "اختر تصنيفاً" : "Choose a category"}</option>
          {SHOP_CATEGORIES.filter(category => isAssignableCategory(category.key)).map(category => <option key={category.key} value={category.key}>{category.parent ? `${isArabic ? SHOP_CATEGORIES.find(parent => parent.key === category.parent)?.ar : SHOP_CATEGORIES.find(parent => parent.key === category.parent)?.en} / ` : ""}{isArabic ? category.ar : category.en}</option>)}
        </select></label>
        <p>{isArabic ? "ترتيب العرض والأولوية" : "Display order & priority"}</p>
        <label><input type="checkbox" checked={value.ownerPriority} onChange={event => change({ ownerPriority: event.target.checked })} />{isArabic ? "أولوية قائمة المالك" : "Owner-list priority"}</label>
        <label>{isArabic ? "ترتيب العرض" : "Display order"}<input type="number" min={0} max={2147483647} step={1} value={value.sortOrder} onChange={event => change({ sortOrder: Number(event.target.value) })} /></label>
        <p>{isArabic ? "الأولوية مستقلة عن اختيار المنتجات المميزة. الصفر يعني ترتيباً تلقائياً ثابتاً بعد المنتجات ذات الأرقام الموجبة، حتى عند تفعيل الأولوية." : "This priority is separate from Featured. Zero means a fixed automatic order after all positively numbered products, even when owner priority is enabled."}</p>
        <button type="button" disabled={busy || !value.slug || !Number.isInteger(value.sortOrder) || value.sortOrder < 0 || value.sortOrder > 2147483647} onClick={() => void save()}>{busy ? (isArabic ? "جارٍ الحفظ…" : "Saving…") : isArabic ? "حفظ التصنيف" : "Save category"}</button>
        {dirty ? <button type="button" disabled={busy} onClick={() => { setDraft(null); setMessage(""); setFailed(false); }}>{isArabic ? "إلغاء تغيير التصنيف" : "Cancel category change"}</button> : null}
      </fieldset>
      {query.data?.reviewRequired ? <p role="note">{isArabic ? "يحتاج إلى تأكيد المالك: " : "Owner confirmation needed: "}{query.data.reviewNote}</p> : null}
    </> : null}
  </details>
  {message ? <p role={failed ? "alert" : "status"} className={failed ? "admin-save-error" : "admin-product-save-status"}>{message}</p> : null}</>;
}
