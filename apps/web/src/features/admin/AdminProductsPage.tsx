import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type SiteLanguage } from "../../content/locales";
import { ApiClientError } from "../../lib/api-error";
import { useSiteLanguage } from "../../app/providers";
import { MAX_PRODUCT_PHOTOS, adminApi, photoFingerprint, type AdminProduct, type AdminProductPatch, type CreateAdminProductFields, type PhotoProgress, type ProductPageParams } from "./admin-api";
import { useBlocker } from "react-router-dom";
import { PhotoFramingEditor } from "./PhotoFramingEditor";
import { catalogueCropStyle, type CatalogueCrop } from "../../../../api/src/lib/photo-framing";
import { ProductPhotosEditor, photosShortLabel } from "./ProductPhotosEditor";
import { SHOP_CATEGORIES, categoryName } from "../catalog/shop-categories";
import { ProductSpacesEditor } from "./ProductSpacesEditor";
import { ProductCategoryEditor } from "./ProductCategoryEditor";
import { acceptedPhotoTypes, imageProblem } from "./product-photo-files";
import { friendlyError } from "../../lib/friendly-error";
import { AdminPager, updateCachedLists, useDebounced, type PageSize } from "./admin-list";

const emptyForm: CreateAdminProductFields = {
  name: "", nameAr: "", description: "", descriptionAr: "", category: "indoor-premium", categoryAr: "نباتات داخلية مميزة", light: "", lightAr: "",
  priceQar: 0, costPrice: 0,
};

function useProductCacheUpdate() {
  const queryClient = useQueryClient();
  return (updated: AdminProduct) => {
    // Every cached admin list (each page, and the full list the pickers use) shows the saved product.
    updateCachedLists<AdminProduct>(queryClient, ["admin", "products"], (items) => items.map((item) => item.id === updated.id ? updated : item));
    void queryClient.invalidateQueries({ queryKey: ["products"] });
    void queryClient.invalidateQueries({ queryKey: ["product"] });
    void queryClient.invalidateQueries({ queryKey: ["catalog-filters"] });
    void queryClient.invalidateQueries({ queryKey: ["catalogue"] });
  };
}

type DetailsDraft = {
  name: string; category: string; light: string; description: string; costPrice: string; watering: string;
  humidity: string; soil: string; temperature: string; sizeNote: string; handlingNote: string;
  // English card only: shared, not translated.
  heightCm: string; potIncluded: "" | "yes" | "no";
  // English card only: shared details that are not translated.
  scientificName: string; compareAt: string; careLevel: string; placement: string; reviewNote: string; searchAliases: string;
  featured: boolean; needsReview: boolean;
};

function draftFor(product: AdminProduct, language: SiteLanguage): DetailsDraft {
  const shared = {
    costPrice: String(product.costPrice ?? ""), scientificName: product.scientificName ?? "", compareAt: product.compareAtPriceQar ? String(product.compareAtPriceQar) : "",
    careLevel: product.careLevel ?? "", placement: product.placement ?? "", reviewNote: product.reviewNote ?? "", searchAliases: product.searchAliases ?? "",
    featured: Boolean(product.featured), needsReview: Boolean(product.needsReview),
    heightCm: product.heightCm ? String(product.heightCm) : "", potIncluded: (product.potIncluded == null ? "" : product.potIncluded ? "yes" : "no") as DetailsDraft["potIncluded"],
  };
  return language === "ar"
    ? { ...shared, name: product.nameAr ?? "", category: product.categoryAr ?? "", light: product.lightAr ?? "", description: product.descriptionAr ?? "", watering: product.wateringAr ?? "", humidity: product.humidityAr ?? "", soil: product.soilAr ?? "", temperature: product.temperatureAr ?? "", sizeNote: product.sizeNoteAr ?? "", handlingNote: product.handlingNoteAr ?? "" }
    : { ...shared, name: product.name, category: product.category, light: product.light ?? "", description: product.description, watering: product.watering ?? "", humidity: product.humidity ?? "", soil: product.soil ?? "", temperature: product.temperature ?? "", sizeNote: product.sizeNote ?? "", handlingNote: product.handlingNote ?? "" };
}

// Edits the language the card is currently showing: English fields (plus cost)
// or the Arabic copy shown on the Arabic storefront.
function ProductDetailsEditor({ product, language }: { product: AdminProduct; language: SiteLanguage }) {
  const { isArabic } = useSiteLanguage();
  const t = isArabic
    ? { title: language === "ar" ? "تعديل التفاصيل العربية" : "تعديل التفاصيل الإنجليزية", name: "الاسم", category: "الفئة", light: "الإضاءة (اتركها فارغة للإكسسوارات)", description: "الوصف", cost: "التكلفة (ر.ق)", save: "حفظ التفاصيل", saving: "جارٍ الحفظ…", saved: "تم حفظ التفاصيل", invalidCost: "يجب أن تكون التكلفة رقمًا صحيحًا غير سالب", nothing: "لا توجد تغييرات", failed: "تعذر حفظ التفاصيل",
        watering: "الري", humidity: "الرطوبة", soil: "التربة", temperature: "درجة الحرارة", height: "الارتفاع مع الأصيص (سم)", invalidHeight: "يجب أن يكون الارتفاع رقمًا صحيحًا بين 1 و1000", sizeNote: "ملاحظة الحجم", handlingNote: "ملاحظة التوصيل والتعامل", pot: "الأصيص", potYes: "مشمول", potNo: "غير مشمول", careHint: "اترك أي بند فارغًا إذا لم يكن مؤكدًا؛ البنود الفارغة لا تظهر للعملاء.", scientific: "الاسم العلمي", compareAt: "السعر قبل التخفيض (ر.ق، اختياري)", invalidCompare: "يجب أن يكون السعر قبل التخفيض رقمًا صحيحًا موجبًا", care: "مستوى العناية", placement: "المكان", none: "غير محدد",
        careLevels: { easy: "سهل", moderate: "متوسط", demanding: "يحتاج عناية" }, placements: { indoor: "داخلي", outdoor: "خارجي", "indoor-outdoor": "داخلي وخارجي" },
        featured: "منتج مميز (يظهر في الصفحة الرئيسية)", needsReview: "يحتاج إلى مراجعة قبل النشر", reviewNote: "ملاحظة المراجعة (للإدارة فقط)", aliases: "كلمات بحث إضافية (أسماء أخرى أو تهجئات، تفصل بينها فواصل)" }
    : { title: language === "ar" ? "Edit Arabic details" : "Edit details", name: "Name", category: "Category", light: "Light (leave empty for accessories)", description: "Description", cost: "Cost (QAR)", save: "Save details", saving: "Saving…", saved: "Details saved", invalidCost: "Cost must be a non-negative whole number", nothing: "No changes to save", failed: "Could not save details",
        watering: "Watering", humidity: "Humidity", soil: "Soil", temperature: "Temperature", height: "Height with pot (cm)", invalidHeight: "Height must be a whole number from 1 to 1000", sizeNote: "Size note", handlingNote: "Delivery and handling note", pot: "Pot", potYes: "Included", potNo: "Not included", careHint: "Leave any item empty unless it is confirmed; empty items are not shown to customers.", scientific: "Botanical name", compareAt: "Original price before a reduction (QAR, optional)", invalidCompare: "The original price must be a positive whole number", care: "Care level", placement: "Placement", none: "Not set",
        careLevels: { easy: "Easy", moderate: "Moderate", demanding: "Needs attention" }, placements: { indoor: "Indoor", outdoor: "Outdoor", "indoor-outdoor": "Indoor or outdoor" },
        featured: "Featured on the home page", needsReview: "Needs checking before publishing", reviewNote: "Review note (admin only)", aliases: "Extra search words (other names or spellings, separated by commas)" };
  const [draft, setDraft] = useState(() => draftFor(product, language));
  const [message, setMessage] = useState("");
  const [open, setOpen] = useState(false);
  const editor = useRef<HTMLDetailsElement>(null);
  const applyUpdate = useProductCacheUpdate();
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (patch: AdminProductPatch) => adminApi.updateProduct(product.id, patch),
    scope: { id: `admin-product-${product.id}` },
    onSuccess: (updated, patch) => { applyUpdate(updated); setMessage(t.saved); if (Object.keys(patch).some(key => ["name", "nameAr", "descriptionAr", "scientificName", "featured", "needsReview"].includes(key))) void queryClient.invalidateQueries({ queryKey: ["admin", "products", "page"] }); },
    onError: (error) => setMessage(friendlyError(error, isArabic ? "ar" : "en")),
  });

  useEffect(() => { setDraft(draftFor(product, language)); setMessage(""); }, [language]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setDraft(current => ({ ...current, name: language === "ar" ? product.nameAr ?? "" : product.name })); }, [product.name, product.nameAr, language]);

  function englishPatch(): AdminProductPatch | string {
    const cost = Number(draft.costPrice);
    if (draft.costPrice.trim() === "" || !Number.isInteger(cost) || cost < 0) return t.invalidCost;
    const compareAt = draft.compareAt.trim() === "" ? null : Number(draft.compareAt);
    if (compareAt !== null && (!Number.isInteger(compareAt) || compareAt <= 0)) return t.invalidCompare;
    const height = draft.heightCm.trim() === "" ? null : Number(draft.heightCm);
    if (height !== null && (!Number.isInteger(height) || height < 1 || height > 1000)) return t.invalidHeight;
    const pot = draft.potIncluded === "" ? null : draft.potIncluded === "yes";
    const light = draft.light.trim() || null;
    const optional = (value: string) => value.trim() || null;
    const differs = (value: string | boolean | number | null, current: string | boolean | number | null | undefined) => value !== (current ?? null);
    return {
      ...(differs(optional(draft.watering), product.watering) ? { watering: optional(draft.watering) } : {}),
      ...(differs(optional(draft.humidity), product.humidity) ? { humidity: optional(draft.humidity) } : {}),
      ...(differs(optional(draft.soil), product.soil) ? { soil: optional(draft.soil) } : {}),
      ...(differs(optional(draft.temperature), product.temperature) ? { temperature: optional(draft.temperature) } : {}),
      ...(differs(optional(draft.sizeNote), product.sizeNote) ? { sizeNote: optional(draft.sizeNote) } : {}),
      ...(differs(optional(draft.handlingNote), product.handlingNote) ? { handlingNote: optional(draft.handlingNote) } : {}),
      ...(differs(height, product.heightCm) ? { heightCm: height } : {}),
      ...(differs(pot, product.potIncluded) ? { potIncluded: pot } : {}),
      ...(differs(optional(draft.scientificName), product.scientificName) ? { scientificName: optional(draft.scientificName) } : {}),
      ...(differs(compareAt, product.compareAtPriceQar) ? { compareAtPriceQar: compareAt } : {}),
      ...(differs(optional(draft.careLevel), product.careLevel) ? { careLevel: optional(draft.careLevel) as AdminProductPatch["careLevel"] } : {}),
      ...(differs(optional(draft.placement), product.placement) ? { placement: optional(draft.placement) as AdminProductPatch["placement"] } : {}),
      ...(differs(optional(draft.reviewNote), product.reviewNote) ? { reviewNote: optional(draft.reviewNote) } : {}),
      ...(differs(optional(draft.searchAliases), product.searchAliases) ? { searchAliases: optional(draft.searchAliases) } : {}),
      ...(draft.featured !== Boolean(product.featured) ? { featured: draft.featured } : {}),
      ...(draft.needsReview !== Boolean(product.needsReview) ? { needsReview: draft.needsReview } : {}),
      ...(draft.name.trim() !== product.name ? { name: draft.name.trim() } : {}),
      ...(draft.category.trim() !== product.category ? { category: draft.category.trim() } : {}),
      ...(light !== (product.light ?? null) ? { light } : {}),
      ...(draft.description.trim() !== product.description ? { description: draft.description.trim() } : {}),
      ...(cost !== product.costPrice ? { costPrice: cost } : {}),
    };
  }

  // Arabic copy is optional; empty fields fall back to English on the storefront.
  function arabicPatch(): AdminProductPatch | string {
    const height = draft.heightCm.trim() === "" ? null : Number(draft.heightCm);
    if (height !== null && (!Number.isInteger(height) || height < 1 || height > 1000)) return t.invalidHeight;
    const changed = (value: string, current: string | null | undefined) => value.trim() && value.trim() !== (current ?? "");
    return {
      ...(height !== (product.heightCm ?? null) ? { heightCm: height } : {}),
      ...(changed(draft.name, product.nameAr) ? { nameAr: draft.name.trim() } : {}),
      ...(changed(draft.category, product.categoryAr) ? { categoryAr: draft.category.trim() } : {}),
      ...(changed(draft.light, product.lightAr) ? { lightAr: draft.light.trim() } : {}),
      ...(changed(draft.description, product.descriptionAr) ? { descriptionAr: draft.description.trim() } : {}),
      ...(changed(draft.watering, product.wateringAr) ? { wateringAr: draft.watering.trim() } : {}),
      ...(changed(draft.humidity, product.humidityAr) ? { humidityAr: draft.humidity.trim() } : {}),
      ...(changed(draft.soil, product.soilAr) ? { soilAr: draft.soil.trim() } : {}),
      ...(changed(draft.temperature, product.temperatureAr) ? { temperatureAr: draft.temperature.trim() } : {}),
      ...(changed(draft.sizeNote, product.sizeNoteAr) ? { sizeNoteAr: draft.sizeNote.trim() } : {}),
      ...(changed(draft.handlingNote, product.handlingNoteAr) ? { handlingNoteAr: draft.handlingNote.trim() } : {}),
    };
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const patch = language === "ar" ? arabicPatch() : englishPatch();
    if (typeof patch === "string") { setMessage(patch); return; }
    if (Object.keys(patch).length === 0) { setMessage(t.nothing); return; }
    setMessage("");
    save.mutate(patch);
  }

  const field = (key: Exclude<keyof DetailsDraft, "featured" | "needsReview" | "potIncluded">) => ({
    value: draft[key],
    onChange: (event: { target: { value: string } }) => setDraft((current) => ({ ...current, [key]: event.target.value })),
  });
  const arabic = language === "ar";
  const suffix = arabic ? "Arabic" : "English";

  return (
    <details ref={editor} className="admin-product-card__editor" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t.title}</summary>
      {open ? (
        <form className="admin-product-details-form" onSubmit={submit} onChange={() => { setMessage(""); }} onInvalidCapture={(event) => {
          // Reveal invalid fields inside collapsed sections before native validation focuses them.
          const group = (event.target as HTMLElement).closest<HTMLDetailsElement>(".admin-product-details-form__group");
          if (group) group.open = true;
        }} dir={arabic ? "rtl" : "ltr"} lang={language}>
          <label>{t.name}<input required={!arabic} minLength={2} maxLength={120} aria-label={`${product.name} ${suffix} name`} {...field("name")} /></label>
          {arabic ? null : <label>{t.cost}<input type="number" min="0" step="1" aria-label={`${product.name} cost`} {...field("costPrice")} /></label>}
          <label>{t.height}<input type="number" min="1" max="1000" step="1" aria-label={`${product.name} height`} {...field("heightCm")} /></label>
          <label className="admin-product-details-form__full">{t.description}<textarea required={!arabic} minLength={10} maxLength={2000} aria-label={`${product.name} ${suffix} description`} {...field("description")} /></label>
          <details className="admin-product-details-form__group">
            <summary>{isArabic ? "العناية والحجم" : "Care & size"}</summary>
            <div className="admin-product-details-form__group-fields">
          <label>{t.light}<input maxLength={160} aria-label={`${product.name} ${suffix} light`} {...field("light")} /></label>
          <p className="admin-product-details-form__full admin-product-details-form__hint">{t.careHint}</p>
          <label>{t.watering}<input maxLength={250} aria-label={`${product.name} ${suffix} watering`} {...field("watering")} /></label>
          <label>{t.humidity}<input maxLength={200} aria-label={`${product.name} ${suffix} humidity`} {...field("humidity")} /></label>
          <label>{t.soil}<input maxLength={200} aria-label={`${product.name} ${suffix} soil`} {...field("soil")} /></label>
          <label>{t.temperature}<input maxLength={200} aria-label={`${product.name} ${suffix} temperature`} {...field("temperature")} /></label>
          {arabic ? null : (
            <>
              <label>{t.pot}
                <select aria-label={`${product.name} pot included`} value={draft.potIncluded} onChange={(event) => setDraft((current) => ({ ...current, potIncluded: event.target.value as DetailsDraft["potIncluded"] }))}>
                  <option value="">{t.none}</option>
                  <option value="yes">{t.potYes}</option>
                  <option value="no">{t.potNo}</option>
                </select>
              </label>
            </>
          )}
          <label>{t.sizeNote}<input maxLength={200} aria-label={`${product.name} ${suffix} size note`} {...field("sizeNote")} /></label>
          <label>{t.handlingNote}<input maxLength={300} aria-label={`${product.name} ${suffix} handling note`} {...field("handlingNote")} /></label>
            </div>
          </details>
          {arabic ? null : (
            <details className="admin-product-details-form__group">
              <summary>{isArabic ? "خيارات المنتج المتقدمة" : "Advanced product options"}</summary>
              <div className="admin-product-details-form__group-fields">
              <label>{t.scientific}<input maxLength={120} dir="ltr" aria-label={`${product.name} botanical name`} {...field("scientificName")} /></label>
              <label>{t.compareAt}<input type="number" min="1" step="1" aria-label={`${product.name} original price`} {...field("compareAt")} /></label>
              <label>{t.care}
                <select aria-label={`${product.name} care level`} {...field("careLevel")}>
                  <option value="">{t.none}</option>
                  {(Object.keys(t.careLevels) as Array<keyof typeof t.careLevels>).map((key) => <option key={key} value={key}>{t.careLevels[key]}</option>)}
                </select>
              </label>
              <label>{t.placement}
                <select aria-label={`${product.name} placement`} {...field("placement")}>
                  <option value="">{t.none}</option>
                  {(Object.keys(t.placements) as Array<keyof typeof t.placements>).map((key) => <option key={key} value={key}>{t.placements[key]}</option>)}
                </select>
              </label>
              <label className="admin-product-details-form__check"><input type="checkbox" checked={draft.featured} onChange={(event) => setDraft((current) => ({ ...current, featured: event.target.checked }))} />{t.featured}</label>
              <label className="admin-product-details-form__check"><input type="checkbox" checked={draft.needsReview} onChange={(event) => setDraft((current) => ({ ...current, needsReview: event.target.checked }))} />{t.needsReview}</label>
              <label className="admin-product-details-form__full">{t.reviewNote}<input maxLength={500} aria-label={`${product.name} review note`} {...field("reviewNote")} /></label>
              <label className="admin-product-details-form__full">{t.aliases}<input maxLength={1000} dir="auto" aria-label={`${product.name} search words`} {...field("searchAliases")} /></label>
              </div>
            </details>
          )}
          <div className="admin-product-details-form__actions">
            <button type="submit" className="primary-button" disabled={save.isPending}>{save.isPending ? t.saving : t.save}</button>
            <button type="button" className="primary-button primary-button--secondary" disabled={save.isPending} onClick={() => { setDraft(draftFor(product, language)); setMessage(""); if (editor.current) { editor.current.open = false; editor.current.querySelector("summary")?.focus(); } setOpen(false); }}>{isArabic ? "إلغاء" : "Cancel"}</button>
            <span aria-live="polite" role={save.isError ? "alert" : undefined}>{message}</span>
          </div>
        </form>
      ) : null}
    </details>
  );
}

function ProductRow({ product, onHoldChange }: { product: AdminProduct; onHoldChange: (id: string, hold: boolean) => void }) {
  const { isArabic: adminIsArabic, language: adminLanguage } = useSiteLanguage();
  const t = adminIsArabic
    ? { price: "السعر (ر.ق)", invalid: "يجب أن يكون رقمًا صحيحًا غير سالب", priceFail: "فشل حفظ السعر", saving: "جارٍ الحفظ…", saved: "تم الحفظ", published: "منشور", draft: "غير منشور", publish: "انقر للنشر", unpublish: "انقر لإلغاء النشر", remove: "حذف", removing: "جارٍ الحذف…", removeFail: "فشل الحذف", hasOrders: "لا يمكن حذف هذا المنتج لأنه موجود في طلبات سابقة. ألغِ نشره بدلًا من ذلك.", cardLanguage: "لغة البطاقة", noArabic: "لا يوجد نص عربي بعد؛ يظهر النص الإنجليزي للعملاء.", confirmDelete: (name: string) => `حذف "${name}"؟ لا يمكن التراجع عن هذا الإجراء.` }
    : { price: "Price (QAR)", invalid: "must be a non-negative whole number", priceFail: "Price save failed", saving: "Saving…", saved: "Saved", published: "Published", draft: "Unpublished", publish: "Click to publish", unpublish: "Click to unpublish", remove: "Delete", removing: "Deleting…", removeFail: "Delete failed", hasOrders: "This product appears in past orders, so it can't be deleted. Unpublish it instead.", cardLanguage: "Card language", noArabic: "No Arabic copy yet; customers see the English text.", confirmDelete: (name: string) => `Delete "${name}"? This cannot be undone.` };
  const queryClient = useQueryClient();
  const applyUpdate = useProductCacheUpdate();
  const [cardLanguage, setCardLanguage] = useState<SiteLanguage>(adminLanguage);
  const [price, setPrice] = useState(String(product.priceQar));
  const [expanded, setExpanded] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [nameError, setNameError] = useState("");
  const [linkMessage, setLinkMessage] = useState("");
  const nameSave = useMutation({
    mutationFn: (patch: AdminProductPatch) => adminApi.updateProduct(product.id, patch),
    scope: { id: `admin-product-${product.id}` },
    onSuccess: updated => { applyUpdate(updated); setEditingName(false); setNameError(""); void queryClient.invalidateQueries({ queryKey: ["admin", "products", "page"] }); },
    onError: error => setNameError(friendlyError(error, adminLanguage)),
  });
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<"priceQar" | "published", string>>>({});
  const [editorOpen, setEditorOpen] = useState(false);
  const timers = useRef<Partial<Record<"priceQar", ReturnType<typeof setTimeout>>>>({});

  useEffect(() => { setCardLanguage(adminLanguage); setEditingName(false); setNameError(""); }, [adminLanguage]);

  const save = useMutation({
    mutationFn: (patch: { priceQar?: number; published?: boolean }) => adminApi.updateProduct(product.id, patch),
    scope: { id: `admin-product-${product.id}` },
    onSuccess: (updated, patch) => {
      if (patch.priceQar !== undefined) setPrice(String(updated.priceQar));
      setFieldErrors((errors) => ({ ...errors, ...(patch.priceQar !== undefined ? { priceQar: undefined } : {}), ...(patch.published !== undefined ? { published: undefined } : {}) }));
      applyUpdate(updated);
      // Publishing or a price change can move the product between views: recount them.
      if (patch.published !== undefined || patch.priceQar !== undefined) void queryClient.invalidateQueries({ queryKey: ["admin", "products", "page"] });
    },
    onError: (_error, patch) => setFieldErrors((errors) => ({ ...errors, ...(patch.priceQar !== undefined ? { priceQar: t.priceFail } : {}), ...(patch.published !== undefined ? { published: friendlyError(_error, adminLanguage) } : {}) })),
  });

  const remove = useMutation({
    mutationFn: () => adminApi.deleteProduct(product.id),
    onSuccess: () => {
      updateCachedLists<AdminProduct>(queryClient, ["admin", "products"], (items) => items.filter((item) => item.id !== product.id));
      void queryClient.invalidateQueries({ queryKey: ["admin", "products"] });
      void queryClient.invalidateQueries({ queryKey: ["products"] });
    },
  });

  const hold = editorOpen || editingName || price !== String(product.priceQar) || save.isPending || nameSave.isPending || Boolean(fieldErrors.priceQar || fieldErrors.published);
  useEffect(() => { onHoldChange(product.id, hold); }, [product.id, hold, onHoldChange]);
  useEffect(() => () => onHoldChange(product.id, false), [product.id, onHoldChange]);

  function persist(field: "priceQar", rawValue: string) {
    const activeTimer = timers.current[field];
    if (activeTimer) clearTimeout(activeTimer);
    delete timers.current[field];
    const label = t.price.replace(/\s*\(.*\)$/, "");
    const value = Number(rawValue);
    if (rawValue.trim() === "" || !Number.isInteger(value) || value < 0) {
      setFieldErrors((errors) => ({ ...errors, [field]: `${label} ${t.invalid}` }));
      return;
    }
    setFieldErrors((errors) => ({ ...errors, [field]: undefined }));
    save.mutate({ [field]: value });
  }

  function schedule(field: "priceQar", rawValue: string) {
    const activeTimer = timers.current[field];
    if (activeTimer) clearTimeout(activeTimer);
    timers.current[field] = setTimeout(() => persist(field, rawValue), 350);
  }

  useEffect(() => () => { Object.values(timers.current).forEach((timer) => clearTimeout(timer)); }, []);

  function handleDelete() {
    if (!window.confirm(t.confirmDelete(product.name))) return;
    remove.mutate();
  }

  const isArabic = cardLanguage === "ar";
  const missingArabic = isArabic && !product.nameAr?.trim();
  const shownName = isArabic ? product.nameAr?.trim() || product.name : product.name;
  const shownCategory = product.assignedCategory ? categoryName(product.assignedCategory, isArabic ? "ar" : "en") : (isArabic ? "بانتظار التصنيف" : "Awaiting category");
  const isPublished = product.published ?? true;
  const photosShort = photosShortLabel(product, adminIsArabic);
  // A zero-price product may be published but cannot be ordered.
  const unpriced = product.priceQar <= 0;
  const unpricedText = adminIsArabic ? "السعر غير محدد: يرى العملاء «السعر قريبًا» ولا يمكنهم طلبه" : "Price not set: customers see \"Price coming soon\" and cannot order it";
  const errorMessage = [fieldErrors.priceQar, fieldErrors.published].filter(Boolean).join(". ");
  const statusText = errorMessage
    ? <span role="alert">{errorMessage}</span>
    : save.isPending || nameSave.isPending ? t.saving : save.isSuccess ? t.saved : nameSave.isSuccess ? (adminIsArabic ? "تم حفظ الاسم" : "Name saved") : "";
  const productPath = `/plants/${encodeURIComponent(product.slug)}`;
  async function copyLink() {
    try { await navigator.clipboard.writeText(new URL(productPath, window.location.origin).href); setLinkMessage(adminIsArabic ? "تم نسخ الرابط" : "Link copied"); }
    catch { setLinkMessage(adminIsArabic ? "تعذر النسخ؛ افتح رابط المنتج وانسخه" : "Could not copy; open the product to copy its link"); }
  }

  return (
    <li className={`admin-product-card${isPublished ? "" : " is-draft"}`} onToggle={event => setEditorOpen(Boolean(event.currentTarget.querySelector("details[open]")))}>
      <ProductPhotosEditor product={product} onSaved={updated => { applyUpdate(updated); if (Boolean(product.image) !== Boolean(updated.image)) void queryClient.invalidateQueries({ queryKey: ["admin", "products", "page"] }); }} onStale={() => void queryClient.invalidateQueries({ queryKey: ["admin", "products"] })} showDescription={expanded} identity={(
        <div className="admin-product-card__details admin-product-card__identity" dir={isArabic ? "rtl" : "ltr"} lang={cardLanguage}>
          {editingName ? <form className="admin-product-inline-name" onSubmit={event => { event.preventDefault(); const value = nameDraft.trim(); if (value.length < 2) return; nameSave.mutate(isArabic ? { nameAr: value } : { name: value }); }}>
            <label><span className="sr-only">{adminIsArabic ? "اسم المنتج" : "Product name"}</span><input autoFocus required minLength={2} maxLength={120} value={nameDraft} onChange={event => setNameDraft(event.target.value)} /></label>
            <div className="admin-product-inline-actions"><button type="submit" className="primary-button" disabled={nameSave.isPending}>{adminIsArabic ? "حفظ" : "Save"}</button><button type="button" className="primary-button primary-button--secondary" disabled={nameSave.isPending} onClick={() => { setEditingName(false); setNameError(""); }}>{adminIsArabic ? "إلغاء" : "Cancel"}</button></div>
            {nameError ? <p role="alert">{nameError}</p> : null}
          </form> : <h2 className="admin-product-card__name"><button type="button" className="admin-product-name-trigger" title={adminIsArabic ? "تعديل الاسم" : "Edit name"} onClick={() => { nameSave.reset(); setNameDraft(isArabic ? product.nameAr ?? "" : product.name); setEditingName(true); }}>{shownName}</button></h2>}
          <ProductCategoryEditor productId={product.id} label={shownCategory} sortOrder={product.categorySortOrder} ownerPriority={product.categoryOwnerPriority} />
          {missingArabic ? <p className="admin-product-card__hint">{t.noArabic}</p> : null}
        <div className="admin-product-card__controls">

          <label className="admin-product-card__field">
            <span>{t.price}</span>
            <input type="number" min="0" step="1" aria-label={`${product.name} price`} aria-invalid={Boolean(fieldErrors.priceQar)} value={price} onChange={(event) => { const value = event.target.value; setPrice(value); schedule("priceQar", value); }} onBlur={() => persist("priceQar", price)} />
          </label>
        </div>

        <div aria-live="polite" className="admin-product-save-status">{statusText}</div>
        {isPublished ? <div className="admin-product-links"><a href={productPath} target="_blank" rel="noopener noreferrer">{adminIsArabic ? "عرض المنتج" : "View product"}</a><button type="button" onClick={() => void copyLink()}>{adminIsArabic ? "نسخ الرابط" : "Copy link"}</button></div> : null}
        {isPublished && linkMessage ? <p role="status" className="admin-product-link-status">{linkMessage}</p> : null}
        <div className="admin-product-card__top">
          <button type="button" className="admin-product-card__expand" aria-expanded={expanded} aria-controls={`product-controls-${product.id}`} aria-label={`${adminIsArabic ? (expanded ? "طي خيارات" : "توسيع خيارات") : (expanded ? "Collapse options for" : "Expand options for")} ${product.name}`} onClick={() => setExpanded(value => !value)}>
            <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="m4 7 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          {/* The badge is the publish switch: Published ⇄ Unpublished. */}
          <button
            type="button"
            className={`admin-product-status-pill admin-product-status-pill--${isPublished ? "published" : "draft"}`}
            aria-pressed={isPublished}
            title={isPublished ? t.unpublish : t.publish}
            disabled={save.isPending}
            onClick={() => save.mutate({ published: !isPublished })}
          >
            {isPublished ? t.published : t.draft}
          </button>
        </div>
        </div>
      )} />

      <div className="admin-product-card__body" hidden={!expanded}>
        <div id={`product-controls-${product.id}`} className="admin-product-card__expanded" hidden={!expanded}>
          <div className="segmented segmented--small" role="group" aria-label={`${product.name} ${t.cardLanguage}`}>
            <button type="button" aria-pressed={!isArabic} onClick={() => { setEditingName(false); setNameError(""); setCardLanguage("en"); }}>EN</button>
            <button type="button" aria-pressed={isArabic} onClick={() => { setEditingName(false); setNameError(""); setCardLanguage("ar"); }} lang="ar">عربي</button>
          </div>
        {product.featured || product.needsReview || photosShort || unpriced ? (
          <p className="admin-product-card__flags">
            {unpriced ? <span className="admin-flag admin-flag--warning" role="note">{unpricedText}</span> : null}
            {photosShort ? <span className="admin-flag admin-flag--review">{photosShort}</span> : null}
            {product.featured ? <span className="admin-flag admin-flag--featured">{adminIsArabic ? "مميز" : "Featured"}</span> : null}
            {product.needsReview ? (
              <span className="admin-flag admin-flag--review" title={product.reviewNote ?? undefined}>
                {adminIsArabic ? "يحتاج مراجعة" : "Needs review"}{product.reviewNote ? `: ${product.reviewNote}` : ""}
              </span>
            ) : null}
          </p>
        ) : null}

        {remove.isError ? <p role="alert" className="admin-product-delete-error">{remove.error instanceof ApiClientError && remove.error.code === "PRODUCT_HAS_ORDERS" ? t.hasOrders : t.removeFail}</p> : null}

        <div className="admin-product-card__footer">
          <ProductDetailsEditor product={product} language={cardLanguage} />
          <details className="admin-product-card__organisation">
            <summary>{adminIsArabic ? "التصنيف والظهور" : "Organisation & display"}</summary>
            <ProductSpacesEditor productId={product.id} />
          </details>
          <button type="button" className="admin-product-card__delete" disabled={remove.isPending} onClick={handleDelete}>
            {remove.isPending ? t.removing : t.remove}
          </button>
        </div>
        </div>
      </div>
    </li>
  );
}

function NewPlantRouteGuard({ dirty, busy, isArabic }: { dirty: boolean; busy: boolean; isArabic: boolean }) {
  const blocker = useBlocker(dirty || busy);
  if (blocker.state !== "blocked") return null;
  return <div className="blog-editor__warning" role="alertdialog" aria-labelledby="new-plant-unsaved-title">
    <h3 id="new-plant-unsaved-title">{isArabic ? "تغييرات نبات غير محفوظة" : "Unsaved new plant"}</h3>
    <p>{isArabic ? "يمكنك متابعة التعديل أو تجاهل المسودة. لا تغادر أثناء الرفع." : "Keep editing or discard the draft. Do not leave during an upload."}</p>
    <button type="button" autoFocus onClick={() => blocker.reset()}>{isArabic ? "متابعة التعديل" : "Keep editing"}</button>
    <button type="button" disabled={busy} onClick={() => blocker.proceed()}>{isArabic ? "تجاهل التغييرات" : "Discard changes"}</button>
  </div>;
}
export function AdminProductsPage({ guardNavigation = false }: { guardNavigation?: boolean } = {}) {
  const { content, isArabic } = useSiteLanguage();
  const t = isArabic ? { add: "إضافة نبات", name: "الاسم", arabicName: "الاسم العربي", slug: "الرابط المختصر", sku: "رمز المنتج", category: "الفئة", arabicCategory: "الفئة العربية", light: "الإضاءة (اختياري، اتركها فارغة للأحواض والتربة والإكسسوارات)", arabicLight: "الإضاءة بالعربية (اختياري)", price: "السعر (ر.ق)", cost: "التكلفة (ر.ق)", description: "الوصف", arabicDescription: "الوصف العربي", alt: "النص البديل للصورة", image: "صور النبات (اختيارية، من 1 إلى 3)", preview: (n: number) => `الصورة المحددة ${n}`, tooMany: "اختر 3 صور كحد أقصى.", sameTwice: "اخترت الصورة نفسها مرتين.", step: (n: number, total: number) => `جارٍ إضافة الصورة ${n} من ${total}…`, partial: "أُضيف النبات، لكن تعذر رفع بعض الصور. أضفها من بطاقة المنتج.", unpricedHint: "بسعر 0 ر.ق يُحفظ النبات غير منشور؛ وإذا نشرته يرى العملاء «السعر قريبًا» ولا يمكنهم طلبه.", adding: "جارٍ الإضافة…", product: "المنتج", status: "الحالة", loading: "جارٍ تحميل المنتجات…", loadError: "تعذر تحميل المنتجات.", addError: "تعذر إضافة النبات", newPlant: "نبات جديد", close: "إغلاق النموذج" } : { add: "Add plant", name: "Name", arabicName: "Arabic name", slug: "Slug", sku: "SKU", category: "Category", arabicCategory: "Arabic category", light: "Light (optional, leave empty for pots, soil and accessories)", arabicLight: "Arabic light (optional)", price: "Price (QAR)", cost: "Cost (QAR)", description: "Description", arabicDescription: "Arabic description", alt: "Image alt text", image: "Plant photos (optional, 1 to 3)", preview: (n: number) => `Selected photo ${n}`, tooMany: "Choose at most 3 photos.", sameTwice: "The same photo was chosen twice.", step: (n: number, total: number) => `Adding photo ${n} of ${total}…`, partial: "The plant was added, but some photos could not be uploaded. Add them from the product card.", unpricedHint: "At 0 QAR the plant is saved unpublished; if you publish it, customers see \"Price coming soon\" and cannot order it.", adding: "Adding…", product: "Product", status: "Status", loading: "Loading products…", loadError: "Could not load products.", addError: "Could not add plant", newPlant: "New plant", close: "Close form" };
  const queryClient = useQueryClient();
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState("");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<Partial<ProductPageParams>>({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [priceChoice, setPriceChoice] = useState("");
  const [minDraft, setMinDraft] = useState("");
  const [maxDraft, setMaxDraft] = useState("");
  const [priceError, setPriceError] = useState(false);
  const changeFilters = (next: Partial<ProductPageParams>) => { setPage(1); setFilters(current => ({ ...current, ...next })); };
  const clearFilters = () => { setPage(1); setFilters({}); setPriceChoice(""); setMinDraft(""); setMaxDraft(""); setPriceError(false); };
  const [sort, setSort] = useState<NonNullable<ProductPageParams["sort"]>>("name");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(25);
  const [heldIds, setHeldIds] = useState<Set<string>>(() => new Set());
  const heldProducts = useRef(new Map<string, AdminProduct>());
  const onHoldChange = useCallback((id: string, hold: boolean) => setHeldIds(current => {
    if (current.has(id) === hold) return current;
    const next = new Set(current); if (hold) next.add(id); else next.delete(id); return next;
  }), []);
  const q = useDebounced(search.trim());
  const lastQuery = useRef(q);
  const effectivePage = lastQuery.current === q ? page : 1;
  useEffect(() => { if (lastQuery.current !== q) { lastQuery.current = q; setPage(1); } }, [q]);
  // One page at a time from the server (search, view and sort happen there); the previous page stays on screen
  // while the next one loads, so the list does not jump.
  const params: ProductPageParams = { page: effectivePage, pageSize, q: q || undefined, sort, ...filters };
  const products = useQuery({ queryKey: ["admin", "products", "page", params], queryFn: () => adminApi.productsPage(params), placeholderData: keepPreviousData });
  useEffect(() => { if (!products.isPlaceholderData && products.data && page > products.data.totalPages) setPage(products.data.totalPages); }, [products.data, products.isPlaceholderData, page]);
  const [formOpen, setFormOpen] = useState(false);
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const photoSelection = useRef(0);
  const [readingPhotos, setReadingPhotos] = useState(false);
  const [imagePreviews, setImagePreviews] = useState<string[]>([]);
  const [crops, setCrops] = useState<Record<number, CatalogueCrop | null>>({});
  const [framingIndex, setFramingIndex] = useState<number | null>(null);
  const [createStep, setCreateStep] = useState("");
  const [createNotice, setCreateNotice] = useState("");
  const imageInput = useRef<HTMLInputElement>(null);
  const putInList = (product: AdminProduct) => {
    updateCachedLists<AdminProduct>(queryClient, ["admin", "products"], (items) => items.map((item) => item.id === product.id ? product : item));
    void queryClient.invalidateQueries({ queryKey: ["admin", "products"] });
  };
  // The product is made with its first photo; the others are then added one at a time. If an extra photo fails, the
  // product stays (it is complete with one photo) and the owner is told to add the rest from its card.
  const create = useMutation({
    mutationFn: async ({ input, files, framing }: { input: CreateAdminProductFields; files: File[]; framing: Record<number, CatalogueCrop | null> }) => {
      if (files.length === 0) {
        return { product: await adminApi.createProduct(input), partial: false };
      }
      const progress = (n: number) => (step: PhotoProgress) => { if (step.step !== "saving") setCreateStep(t.step(n, files.length)); };
      let product = framing[0]
        ? await adminApi.createProductWithImage(input, files[0], undefined, progress(1), framing[0])
        : await adminApi.createProductWithImage(input, files[0], undefined, progress(1));
      putInList(product);
      for (const [index, file] of files.slice(1).entries()) {
        try {
          product = framing[index + 1]
            ? await adminApi.addPhoto(product.id, file, input.imageAltText?.trim() || product.name, progress(index + 2), undefined, framing[index + 1])
            : await adminApi.addPhoto(product.id, file, input.imageAltText?.trim() || product.name, progress(index + 2));
          putInList(product);
        } catch {
          return { product, partial: true };
        }
      }
      return { product, partial: false };
    },
    onSuccess: ({ partial }) => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "products"] });
      void queryClient.invalidateQueries({ queryKey: ["catalogue"] });
      void queryClient.invalidateQueries({ queryKey: ["catalog-filters"] });
      void queryClient.invalidateQueries({ queryKey: ["products"] });
      setForm(emptyForm);
      setImageFiles([]);
      setImagePreviews([]); setCrops({}); setFramingIndex(null);
      if (imageInput.current) imageInput.current.value = "";
      setFormError(partial ? t.partial : "");
      setCreateNotice(partial ? "" : (isArabic ? "تم إضافة النبات" : "Plant added successfully"));
    },
    onError: (error) => setFormError(friendlyError(error, isArabic ? "ar" : "en")),
    onSettled: () => setCreateStep(""),
  });

  function updateField(field: keyof typeof form, value: string | number) {
    setCreateNotice("");
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function readImages(files: File[]) {
    setCreateNotice("");
    const selection = ++photoSelection.current;
    setReadingPhotos(false);
    setImageFiles([]);
    setImagePreviews([]); setCrops({}); setFramingIndex(null);
    if (files.length === 0) return;
    const problem = files.length > MAX_PRODUCT_PHOTOS ? t.tooMany : files.map((file) => imageProblem(file, isArabic)).find(Boolean);
    if (problem) { setFormError(problem); return; }
    setReadingPhotos(true);
    const fingerprints = await Promise.all(files.map(photoFingerprint));
    if (selection !== photoSelection.current) return;
    if (fingerprints.some((print, index) => print && fingerprints.indexOf(print) !== index)) { setReadingPhotos(false); setFormError(t.sameTwice); return; }
    setImageFiles(files);
    setFormError("");
    const previews = await Promise.all(files.map((file) => new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.addEventListener("load", () => resolve(typeof reader.result === "string" ? reader.result : ""));
      reader.addEventListener("error", () => resolve(""));
      reader.readAsDataURL(file);
    })));
    if (selection !== photoSelection.current) return;
    setImagePreviews(previews);
    setReadingPhotos(false);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (readingPhotos || create.isPending || framingIndex !== null) return;
    setFormError(""); setCreateNotice("");
    create.mutate({
      files: imageFiles,
      framing: crops,
      input: {
        ...form,
        imageAltText: imageFiles.length ? form.imageAltText?.trim() || form.name.trim().replace(/^[a-z]/, letter => letter.toUpperCase()) : undefined,
        light: form.light?.trim() || undefined,
        lightAr: form.lightAr?.trim() || undefined,
        priceQar: Number(form.priceQar),
        costPrice: Number(form.costPrice),
      },
    });
  }

  // Closing the form retains its draft; protect browser reload/close while work is unfinished.
  const dirty = JSON.stringify(form) !== JSON.stringify(emptyForm) || imageFiles.length > 0 || readingPhotos || create.isPending;
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const listCopy = isArabic
    ? { search: "البحث في المنتجات", placeholder: "الاسم أو الرمز أو الاسم العلمي…", sort: "الترتيب", sorts: { name: "الاسم", newest: "الأحدث", "price-asc": "السعر: الأقل أولًا", "price-desc": "السعر: الأعلى أولًا" }, empty: "لا توجد منتجات مطابقة." }
    : { search: "Search products", placeholder: "Name, SKU or botanical name…", sort: "Sort", sorts: { name: "Name", newest: "Newest", "price-asc": "Price: low to high", "price-desc": "Price: high to low" }, empty: "No products match." };
  const matchingProducts = products.data?.items ?? [];
  for (const product of matchingProducts) heldProducts.current.set(product.id, product);
  const retainedProducts = [...heldIds].filter(id => !matchingProducts.some(product => product.id === id)).map(id => heldProducts.current.get(id)).filter((product): product is AdminProduct => Boolean(product));
  const filteredProducts = [...matchingProducts, ...retainedProducts];
  const parent = SHOP_CATEGORIES.find(c => c.key === filters.category)?.parent ?? filters.category ?? "";
  const children = SHOP_CATEGORIES.filter(c => c.parent === parent);
  const activeCount = [filters.category, filters.publication, filters.photo, filters.priceMode, filters.review, filters.featured, filters.arabic].filter(Boolean).length;
  const selectPrice = (choice: string) => {
    setPriceChoice(choice); setPriceError(false);
    const next: Partial<ProductPageParams> = { priceMode: undefined, priceMin: undefined, priceMax: undefined };
    if (choice === "unset" || choice === "candidates") next.priceMode = choice;
    if (choice === "10" || choice === "99") { next.priceMode = "range"; next.priceMin = Number(choice); next.priceMax = Number(choice); }
    if (choice === "under") { next.priceMode = "range"; next.priceMin = 1; next.priceMax = 99; }
    changeFilters(next);
  };
  const applyRange = () => {
    const valid = (v: string) => !v || (/^\d+$/.test(v) && Number(v) <= 2147483647);
    if (!valid(minDraft) || !valid(maxDraft) || (minDraft !== "" && maxDraft !== "" && Number(minDraft) > Number(maxDraft))) { setPriceError(true); return; }
    setPriceError(false); changeFilters({ priceMode: minDraft || maxDraft ? "range" : undefined, priceMin: minDraft ? Number(minDraft) : undefined, priceMax: maxDraft ? Number(maxDraft) : undefined });
  };

  return (
    <section className="page-shell admin-page" data-testid="admin-products-page">
      <datalist id="product-categories">{SHOP_CATEGORIES.map(category => <option key={category.key} value={category.key}>{category.en}</option>)}</datalist>
      <div className="page-shell__header">
        <p className="eyebrow">{content.admin.products}</p>
        <h1>{content.admin.products}</h1>
      </div>

      {guardNavigation ? <NewPlantRouteGuard dirty={dirty} busy={readingPhotos || create.isPending} isArabic={isArabic} /> : null}
      <section className="admin-product-form-card">
        <button type="button" className="primary-button admin-product-form-card__toggle" disabled={create.isPending || framingIndex !== null} aria-expanded={formOpen} aria-controls="admin-new-plant" onClick={() => setFormOpen((open) => !open)}>
          {formOpen ? t.close : `+ ${t.newPlant}`}
        </button>
        {formOpen ? (
      <form id="admin-new-plant" className="admin-product-form" onSubmit={submit}>
        <h2>{t.add}</h2>
        <div className="admin-product-form__grid">
          <label>{t.name}<input required value={form.name} onChange={(event) => updateField("name", event.target.value)} /></label>
          <label>{t.arabicName}<input dir="rtl" required value={form.nameAr} onChange={(event) => updateField("nameAr", event.target.value)} /></label>
          <label>{t.category}<select required value={form.category} onChange={(event) => { updateField("category", event.target.value); updateField("categoryAr", SHOP_CATEGORIES.find(category => category.key === event.target.value)?.ar ?? ""); }}>{SHOP_CATEGORIES.filter(category => category.parent || category.key === "garden-materials").map(category => <option key={category.key} value={category.key}>{isArabic ? category.ar : category.en}</option>)}</select></label>

          <label>{t.light}<input maxLength={160} value={form.light} onChange={(event) => updateField("light", event.target.value)} /></label>
          <label>{t.arabicLight}<input maxLength={160} dir="rtl" value={form.lightAr} onChange={(event) => updateField("lightAr", event.target.value)} /></label>
          <label>{t.price}<input required type="number" min="0" step="1" value={form.priceQar} onChange={(event) => updateField("priceQar", Number(event.target.value))} />
            {Number(form.priceQar) <= 0 ? <span className="admin-product-form__hint">{t.unpricedHint}</span> : null}
          </label>
          <label>{t.cost}<input required type="number" min="0" step="1" value={form.costPrice} onChange={(event) => updateField("costPrice", Number(event.target.value))} /></label>
          <label className="admin-product-form__full">{t.description}<textarea required minLength={10} value={form.description} onChange={(event) => updateField("description", event.target.value)} /></label>
          <label className="admin-product-form__full">{t.arabicDescription}<textarea dir="rtl" required minLength={10} value={form.descriptionAr} onChange={(event) => updateField("descriptionAr", event.target.value)} /></label>
          <label>{t.image}<input ref={imageInput} type="file" multiple disabled={create.isPending || framingIndex !== null} accept={acceptedPhotoTypes()} onChange={(event) => void readImages([...(event.target.files ?? [])])} /><span className="admin-product-form__hint">{isArabic ? "اختيارية؛ يمكن إضافة الصور لاحقًا." : "Optional; photographs can be added later."}</span></label>
        </div>
        <details className="admin-product-form__accessibility"><summary>{isArabic ? "وصف الصورة (اختياري)" : "Photo accessibility (optional)"}</summary><label>{t.alt}<input maxLength={200} value={form.imageAltText ?? ""} onChange={event => updateField("imageAltText", event.target.value)} placeholder={form.name} /></label><p className="admin-product-form__hint">{isArabic ? "يُستخدم اسم المنتج تلقائيًا إذا تُرك الوصف فارغًا." : "The product name is used automatically when left blank."}</p></details>
        {imagePreviews.length ? (
          <ol className="admin-product-form__photos">
            {imagePreviews.map((preview, index) => (
              <li key={index}><div className="admin-product-form__preview-frame"><img className="admin-product-form__preview" src={preview} alt={t.preview(index + 1)} style={crops[index] ? catalogueCropStyle(crops[index]!) : undefined} /></div>
                {index === 0 ? <span>{isArabic ? "الرئيسية" : "Main"}</span> : null}
                <button type="button" disabled={create.isPending || readingPhotos || framingIndex !== null || !preview} onClick={() => setFramingIndex(index)}>{isArabic ? `ضبط الصورة ${index + 1}` : `Frame photo ${index + 1}`}</button>
              </li>
            ))}
          </ol>
        ) : null}
        {framingIndex !== null && imagePreviews[framingIndex] ? <PhotoFramingEditor key={framingIndex} draft isArabic={isArabic} busy={create.isPending}
          photo={{ key: String(framingIndex), url: imagePreviews[framingIndex], detailUrl: null, altText: t.preview(framingIndex + 1), width: null, height: null, contentHash: null, catalogueCrop: crops[framingIndex] ? JSON.stringify(crops[framingIndex]) : null }}
          onSave={crop => { setCrops(current => ({ ...current, [framingIndex]: crop })); setFramingIndex(null); }} onCancel={() => setFramingIndex(null)} /> : null}
        {createStep ? <p role="status">{createStep}</p> : null}
        <button className="primary-button" type="submit" disabled={create.isPending || readingPhotos || framingIndex !== null}>{create.isPending ? t.adding : t.add}</button>
      </form>
        ) : null}
        {formError ? <p role="alert">{formError}</p> : null}
        {createNotice ? <p role="status" className="admin-product-save-status">{createNotice}</p> : null}
      </section>

      <div className="table-card admin-products-panel">
        <div className="product-filters">
          <div className="product-filters__top">
            <label>{listCopy.search}<input id="admin-products-search-input" type="search" placeholder={listCopy.placeholder} value={search} onChange={event => setSearch(event.target.value)} /></label>
            <label>{listCopy.sort}<select value={sort} onChange={event => { setPage(1); setSort(event.target.value as typeof sort); }}>{(Object.keys(listCopy.sorts) as Array<keyof typeof listCopy.sorts>).map(key => <option key={key} value={key}>{listCopy.sorts[key]}</option>)}</select></label>
            <button type="button" aria-expanded={filtersOpen} aria-controls="product-filter-options" onClick={() => setFiltersOpen(value => !value)}>{isArabic ? "عوامل التصفية" : "Filters"} ({activeCount})</button>
          </div>
          <div className="product-filters__category">
            <label>{isArabic ? "التصنيف" : "Category"}<select value={parent} onChange={event => changeFilters({ category: event.target.value || undefined })}><option value="">{isArabic ? "كل التصنيفات" : "All categories"}</option>{SHOP_CATEGORIES.filter(c => !c.parent).map(c => <option key={c.key} value={c.key}>{isArabic ? c.ar : c.en}</option>)}<option value="uncategorized">{isArabic ? "بلا تصنيف" : "No category"}</option></select></label>
            {children.length ? <label>{isArabic ? "التصنيف الفرعي" : "Subcategory"}<select value={filters.category === parent ? "" : filters.category ?? ""} onChange={event => changeFilters({ category: event.target.value || parent })}><option value="">{isArabic ? "كل التصنيفات الفرعية" : "All subcategories"}</option>{children.map(c => <option key={c.key} value={c.key}>{isArabic ? c.ar : c.en}{c.key === "rare-exotic-plants" ? (isArabic ? " (قد يكون فارغاً)" : " (may be empty)") : ""}</option>)}</select></label> : null}
            <div className="product-filters__summary"><span aria-live="polite">{products.isPlaceholderData ? (isArabic ? "جارٍ تحديث النتائج…" : "Updating results…") : products.data ? (isArabic ? `المنتجات المطابقة: ${products.data.totalItems}` : `${products.data.totalItems} matching products`) : ""}</span><button type="button" onClick={clearFilters} disabled={!activeCount && !priceChoice}>{isArabic ? "مسح عوامل التصفية" : "Clear filters"}</button></div>
          </div>
          <div id="product-filter-options" className="product-filters__grid" hidden={!filtersOpen}>
            <label>{isArabic ? "حالة النشر" : "Publication"}<select value={filters.publication ?? ""} onChange={e => changeFilters({ publication: (e.target.value || undefined) as ProductPageParams["publication"] })}><option value="">{isArabic ? "الكل" : "All"}</option><option value="published">{isArabic ? "منشور" : "Published"}</option><option value="unpublished">{isArabic ? "غير منشور" : "Unpublished"}</option></select></label>
            <label>{isArabic ? "الصور" : "Photos"}<select value={filters.photo ?? ""} onChange={e => changeFilters({ photo: (e.target.value || undefined) as ProductPageParams["photo"] })}><option value="">{isArabic ? "الكل" : "Any"}</option><option value="missing">{isArabic ? "بلا صورة" : "No photo"}</option><option value="present">{isArabic ? "لديه صورة" : "Has photo"}</option></select></label>
            <label>{isArabic ? "السعر" : "Price"}<select value={priceChoice} onChange={e => selectPrice(e.target.value)}><option value="">{isArabic ? "الكل" : "Any"}</option><option value="unset">{isArabic ? "السعر غير محدد" : "Price not set"}</option><option value="10">{isArabic ? "10 ر.ق للمراجعة" : "10 QAR review"}</option><option value="99">{isArabic ? "99 ر.ق للمراجعة" : "99 QAR review"}</option><option value="candidates">{isArabic ? "10 أو 99 ر.ق للمراجعة" : "Possible temporary (10 or 99 QAR)"}</option><option value="under">{isArabic ? "أقل من 100 ر.ق" : "Under 100 QAR"}</option><option value="custom">{isArabic ? "نطاق مخصص" : "Custom range"}</option></select></label>
            {priceChoice === "custom" ? <div className="product-filters__range"><label>{isArabic ? "الحد الأدنى (ر.ق)" : "Minimum (QAR)"}<input inputMode="numeric" value={minDraft} aria-invalid={priceError} onChange={e => setMinDraft(e.target.value)} /></label><label>{isArabic ? "الحد الأقصى (ر.ق)" : "Maximum (QAR)"}<input inputMode="numeric" value={maxDraft} aria-invalid={priceError} onChange={e => setMaxDraft(e.target.value)} /></label><button type="button" onClick={applyRange}>{isArabic ? "تطبيق" : "Apply"}</button>{priceError ? <p role="alert">{isArabic ? "أدخل نطاقاً صحيحاً بأعداد صحيحة غير سالبة." : "Enter a valid range of non-negative whole numbers."}</p> : null}</div> : null}
            <label>{isArabic ? "النص العربي" : "Arabic"}<select value={filters.arabic ?? ""} onChange={e => changeFilters({ arabic: (e.target.value || undefined) as ProductPageParams["arabic"] })}><option value="">{isArabic ? "الكل" : "Any"}</option><option value="missing-any">{isArabic ? "اسم أو وصف ناقص" : "Missing Arabic name or description"}</option><option value="missing-name">{isArabic ? "الاسم ناقص" : "Missing Arabic name"}</option><option value="missing-description">{isArabic ? "الوصف ناقص" : "Missing Arabic description"}</option></select></label>
            <label className="product-filters__check"><input type="checkbox" checked={!!filters.review} onChange={e => changeFilters({ review: e.target.checked ? "required" : undefined })} />{isArabic ? "يحتاج مراجعة" : "Needs review"}</label>
            <label className="product-filters__check"><input type="checkbox" checked={!!filters.featured} onChange={e => changeFilters({ featured: e.target.checked ? "true" : undefined })} />{isArabic ? "مميز" : "Featured"}</label>
          </div>
        </div>

        {retainedProducts.length ? <p role="status">{isArabic ? "تظل المنتجات قيد التعديل ظاهرة حتى تنتهي من تعديلها، ولا تُحتسب ضمن النتائج المطابقة." : "Products being edited remain visible until editing is finished; they are not included in the matching count."}</p> : null}
        <ul className="admin-product-list" aria-busy={products.isFetching || undefined}>
          {filteredProducts.map((product) => <ProductRow key={product.id} product={product} onHoldChange={onHoldChange} />)}
        </ul>
        {products.isSuccess && filteredProducts.length === 0 ? <p className="admin-products-search__empty">{listCopy.empty}</p> : null}
        {products.data ? (
          <AdminPager page={products.data.page} pageSize={products.data.pageSize} totalItems={products.data.totalItems} totalPages={products.data.totalPages}
            isArabic={isArabic} busy={products.isFetching} onPage={(next) => { setPage(next); window.scrollTo({ top: 0, behavior: "smooth" }); }} onPageSize={(size) => { setPage(1); setPageSize(size); }} />
        ) : null}
        {products.isPending ? <p>{t.loading}</p> : null}
        {products.isError ? <p role="alert">{t.loadError}</p> : null}
      </div>
    </section>
  );
}
