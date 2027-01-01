import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type SiteLanguage } from "../../content/locales";
import { ApiClientError } from "../../lib/api-error";
import { useSiteLanguage } from "../../app/providers";
import { MAX_PRODUCT_PHOTOS, adminApi, photoFingerprint, type AdminProduct, type AdminProductPatch, type CreateAdminProductFields, type PhotoProgress, type ProductPageParams } from "./admin-api";
import { useBlocker } from "react-router-dom";
import { PhotoFramingEditor } from "./PhotoFramingEditor";
import { catalogueCropStyle, type CatalogueCrop } from "../../../../api/src/lib/photo-framing";
import { FallbackImage } from "../../components/FallbackImage";
import { ProductImagePlaceholder } from "../../components/ProductImagePlaceholder";
import { ProductPhotosEditor, photosShortLabel } from "./ProductPhotosEditor";
import { SHOP_CATEGORIES, categoryName } from "../catalog/shop-categories";
import { ProductCategoryEditor } from "./ProductCategoryEditor";
import { acceptedPhotoTypes, imageProblem } from "./product-photo-files";
import { friendlyError } from "../../lib/friendly-error";
import { withUploadCode } from "./upload-code";
import { AdminPager, updateCachedLists, useDebounced, type PageSize } from "./admin-list";
import { AdminIcon } from "./adminIcons";
import { CARE_KEYS, careFieldLabel, CareTemplateBar, type CareKey } from "./CareTemplates";

const emptyForm: CreateAdminProductFields = {
  name: "", nameAr: "", description: "", descriptionAr: "", category: "indoor-premium", categoryAr: "نباتات داخلية مميزة", light: "", lightAr: "",
  watering: "", wateringAr: "", humidity: "", humidityAr: "", soil: "", soilAr: "", temperature: "", temperatureAr: "", careLevel: "", handlingNote: "", handlingNoteAr: "",
  priceQar: 0,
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

type EditorSection = "general" | "media" | "care";
type TextField = "name" | "nameAr" | "description" | "descriptionAr" | "light" | "lightAr" | "watering" | "wateringAr" | "humidity" | "humidityAr" | "soil" | "soilAr" | "temperature" | "temperatureAr" | "sizeNote" | "sizeNoteAr" | "handlingNote" | "handlingNoteAr" | "scientificName" | "searchAliases" | "reviewNote" | "heightCm" | "careLevel";
type DraftField = TextField | "featured" | "needsReview";
type Draft = Partial<Record<DraftField, string | boolean>>;
const generalFields = ["name", "description"] as const;
const careFields = ["light", "watering", "humidity", "soil", "temperature", "sizeNote", "handlingNote"] as const;
const sharedGeneral = ["heightCm", "scientificName", "searchAliases", "featured"] as const;
const sharedCare = ["careLevel", "needsReview", "reviewNote"] as const;

// Draft overrides are keyed by the actual API field, not by the visible language.
// Clean values follow the latest server record; switching languages or panels never
// resets dirty values, and saving one panel cannot submit another panel's edits.
function ProductDetailsEditor({ product, language, section, onDirtyChange }: { product: AdminProduct; language: SiteLanguage; section: Exclude<EditorSection, "media">; onDirtyChange: (dirty: boolean) => void }) {
  const { isArabic } = useSiteLanguage();
  const t = isArabic ? {
    name: "الاسم", description: "الوصف", light: "الإضاءة", watering: "الري", humidity: "الرطوبة", soil: "التربة", temperature: "درجة الحرارة", height: "الارتفاع مع الأصيص (سم)", sizeNote: "ملاحظة الحجم", handlingNote: "ملاحظة التوصيل والتعامل", scientific: "الاسم العلمي", care: "مستوى العناية", none: "غير محدد", careLevels: { easy: "سهل", moderate: "متوسط", demanding: "يحتاج عناية" }, featured: "منتج مميز (يظهر في الصفحة الرئيسية)", needsReview: "يحتاج إلى مراجعة قبل النشر", reviewNote: "ملاحظة المراجعة (للإدارة فقط)", aliases: "كلمات بحث إضافية", save: "حفظ التفاصيل", saving: "جارٍ الحفظ…", saved: "تم حفظ التفاصيل", nothing: "لا توجد تغييرات", cancel: "إلغاء", invalidHeight: "يجب أن يكون الارتفاع رقمًا صحيحًا بين 1 و1000", careHint: "اترك أي بند فارغًا إذا لم يكن مؤكدًا؛ البنود الفارغة لا تظهر للعملاء."
  } : {
    name: "Name", description: "Description", light: "Light", watering: "Watering", humidity: "Humidity", soil: "Soil", temperature: "Temperature", height: "Height with pot (cm)", sizeNote: "Size note", handlingNote: "Delivery and handling note", scientific: "Botanical name", care: "Care level", none: "Not set", careLevels: { easy: "Easy", moderate: "Moderate", demanding: "Needs attention" }, featured: "Featured on the home page", needsReview: "Needs checking before publishing", reviewNote: "Review note (admin only)", aliases: "Extra search words (other names or spellings, separated by commas)", save: "Save details", saving: "Saving…", saved: "Details saved", nothing: "No changes to save", cancel: "Cancel", invalidHeight: "Height must be a whole number from 1 to 1000", careHint: "Leave any item empty unless it is confirmed; empty items are not shown to customers."
  };
  const [draft, setDraft] = useState<Draft>({});
  const [message, setMessage] = useState("");
  // Fields a template filled in the other language are saved with this one, or they would be left behind.
  const [templateKeys, setTemplateKeys] = useState<CareKey[]>([]);
  const [templateEditing, setTemplateEditing] = useState(false);
  const dirty = templateEditing || (Object.entries(draft) as Array<[DraftField, string | boolean]>).some(([key, value]) =>
    typeof value === "boolean" ? value !== Boolean(product[key]) : value !== String(product[key] ?? ""));
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  const applyUpdate = useProductCacheUpdate();
  const queryClient = useQueryClient();
  const arabic = language === "ar";
  const suffix = arabic ? "Arabic" : "English";
  const translated = (key: typeof generalFields[number] | typeof careFields[number]): TextField => arabic ? `${key}Ar` : key;
  const keys: DraftField[] = section === "general" ? [...generalFields.map(translated), ...sharedGeneral] : [...new Set<DraftField>([...careFields.map(translated), ...sharedCare, ...templateKeys])];
  const save = useMutation({
    mutationFn: ({ patch }: { patch: AdminProductPatch; submitted: Draft }) => adminApi.updateProduct(product.id, patch),
    scope: { id: `admin-product-${product.id}` },
    onSuccess: (updated, { patch, submitted }) => {
      applyUpdate(updated);
      setDraft(current => {
        const next = { ...current };
        for (const key of Object.keys(submitted) as DraftField[]) {
          if (next[key] === submitted[key]) delete next[key];
        }
        return next;
      });
      setMessage(t.saved);
      if (Object.keys(patch).some(key => ["name", "nameAr", "descriptionAr", "scientificName", "featured", "needsReview"].includes(key))) void queryClient.invalidateQueries({ queryKey: ["admin", "products", "page"] });
    },
    onError: error => setMessage(friendlyError(error, isArabic ? "ar" : "en")),
  });

  function change(key: DraftField, value: string | boolean) {
    setDraft(current => ({ ...current, [key]: value }));
    setMessage("");
  }
  const field = (key: TextField) => ({
    value: String(draft[key] ?? product[key] ?? ""),
    onChange: (event: { target: { value: string } }) => change(key, event.target.value),
    dir: key === "scientificName" ? "ltr" : key === "searchAliases" ? "auto" : key === "heightCm" || key === "careLevel" ? undefined : arabic ? "rtl" : "ltr",
  });
  const check = (key: "featured" | "needsReview") => ({
    checked: Boolean(draft[key] ?? product[key]),
    onChange: (event: { target: { checked: boolean } }) => change(key, event.target.checked),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    const entries: Array<[DraftField, string | boolean | number | null]> = [];
    const submitted: Draft = {};
    for (const key of keys) {
      const raw = draft[key];
      if (raw === undefined) continue;
      let value: string | boolean | number | null = typeof raw === "string" ? raw.trim() : raw;
      if (key === "heightCm") {
        value = value === "" ? null : Number(value);
        if (value !== null && (!Number.isInteger(value) || value < 1 || value > 1000)) { setMessage(t.invalidHeight); return; }
      } else if (key.endsWith("Ar") && value === "") {
        // Preserve the current API's optional Arabic text semantics: blank is not sent.
        continue;
      } else if (value === "" && key !== "name" && key !== "description") value = null;
      const previous = typeof value === "boolean" ? Boolean(product[key]) : product[key] ?? null;
      if (value !== previous) { entries.push([key, value]); submitted[key] = raw; }
    }
    if (!entries.length) { setMessage(t.nothing); return; }
    setMessage("");
    save.mutate({ patch: Object.fromEntries(entries) as AdminProductPatch, submitted });
  }

  const careInput = (key: typeof careFields[number], label: string, maxLength: number, accessibleName: string = key, full = false) => <label className={full ? "admin-product-details-form__full" : undefined}>{label}<input maxLength={maxLength} aria-label={`${product.name} ${suffix} ${accessibleName}`} {...field(translated(key))} /></label>;
  return <form className="admin-product-details-form" onSubmit={submit} dir={isArabic ? "rtl" : "ltr"}>
    {section === "general" ? <>
      <label>{t.name}<input required={!arabic} minLength={2} maxLength={120} aria-label={`${product.name} ${suffix} name`} {...field(translated("name"))} /></label>
      <label>{t.height}<input type="number" min="1" max="1000" step="1" aria-label={`${product.name} height`} {...field("heightCm")} /></label>
      <label className="admin-product-details-form__full">{t.description}<textarea required={!arabic} minLength={10} maxLength={2000} aria-label={`${product.name} ${suffix} description`} {...field(translated("description"))} /></label>
      <label>{t.scientific}<input maxLength={120} aria-label={`${product.name} botanical name`} {...field("scientificName")} /></label>
      <label className="admin-product-details-form__full">{t.aliases}<input maxLength={1000} aria-label={`${product.name} search words`} {...field("searchAliases")} /></label>
      <label className="admin-product-details-form__check"><input type="checkbox" {...check("featured")} />{t.featured}</label>
    </> : <>
      <p className="admin-product-details-form__full admin-product-details-form__hint">{t.careHint}</p>
      <div className="admin-product-details-form__full">
        <CareTemplateBar isArabic={isArabic} language={language} onEditingChange={setTemplateEditing} values={Object.fromEntries(CARE_KEYS.map(key => [key, String(draft[key] ?? product[key] ?? "")]))}
          onApply={patch => { setDraft(current => ({ ...current, ...patch })); setTemplateKeys(Object.keys(patch) as CareKey[]); setMessage(""); }} />
      </div>
      <label>{t.care}<select aria-label={`${product.name} care level`} {...field("careLevel")}><option value="">{t.none}</option>{(Object.keys(t.careLevels) as Array<keyof typeof t.careLevels>).map(key => <option key={key} value={key}>{t.careLevels[key]}</option>)}</select></label>
      {careInput("light", t.light, 160)}
      {careInput("watering", t.watering, 250)}
      {careInput("humidity", t.humidity, 200)}
      {careInput("soil", t.soil, 200)}
      {careInput("temperature", t.temperature, 200)}
      {careInput("sizeNote", t.sizeNote, 200, "size note", true)}
      {careInput("handlingNote", t.handlingNote, 300, "handling note", true)}
      <label className="admin-product-details-form__check"><input type="checkbox" {...check("needsReview")} />{t.needsReview}</label>
      <label className="admin-product-details-form__full">{t.reviewNote}<input maxLength={500} aria-label={`${product.name} review note`} {...field("reviewNote")} /></label>
    </>}
    <div className="admin-product-details-form__actions">
      <button type="submit" className="primary-button" disabled={save.isPending}>{save.isPending ? t.saving : t.save}</button>
      <button type="button" className="primary-button primary-button--secondary" disabled={save.isPending} onClick={() => { setDraft(current => { const next = { ...current }; for (const key of keys) delete next[key]; return next; }); setTemplateKeys([]); setMessage(""); }}>{t.cancel}</button>
      <span aria-live="polite" role={save.isError ? "alert" : undefined}>{message}</span>
    </div>
  </form>;
}

function ProductRow({ product, onHoldChange, onDirtyChange }: { product: AdminProduct; onHoldChange: (id: string, hold: boolean) => void; onDirtyChange: (id: string, dirty: boolean) => void }) {
  const { isArabic: adminIsArabic, language: adminLanguage } = useSiteLanguage();
  const t = adminIsArabic
    ? { price: "السعر (ر.ق)", invalid: "يجب أن يكون رقمًا صحيحًا غير سالب", priceFail: "فشل حفظ السعر", saving: "جارٍ الحفظ…", saved: "تم الحفظ", published: "منشور", draft: "غير منشور", publish: "انقر للنشر", unpublish: "انقر لإلغاء النشر", remove: "حذف", removing: "جارٍ الحذف…", removeFail: "فشل الحذف", hasOrders: "لا يمكن حذف هذا المنتج لأنه موجود في طلبات سابقة. ألغِ نشره بدلًا من ذلك.", cardLanguage: "لغة البطاقة", noArabic: "لا يوجد نص عربي بعد؛ يظهر النص الإنجليزي للعملاء.", confirmDelete: (name: string) => `حذف "${name}"؟ لا يمكن التراجع عن هذا الإجراء.` }
    : { price: "Price (QAR)", invalid: "must be a non-negative whole number", priceFail: "Price save failed", saving: "Saving…", saved: "Saved", published: "Published", draft: "Unpublished", publish: "Click to publish", unpublish: "Click to unpublish", remove: "Delete", removing: "Deleting…", removeFail: "Delete failed", hasOrders: "This product appears in past orders, so it can't be deleted. Unpublish it instead.", cardLanguage: "Card language", noArabic: "No Arabic copy yet; customers see the English text.", confirmDelete: (name: string) => `Delete "${name}"? This cannot be undone.` };
  const queryClient = useQueryClient();
  const applyUpdate = useProductCacheUpdate();
  const [chosenLanguage, setCardLanguage] = useState<SiteLanguage | null>(null);
  const cardLanguage: SiteLanguage = chosenLanguage ?? adminLanguage;
  useEffect(() => { setCardLanguage(null); }, [adminLanguage]);
  const [price, setPrice] = useState(String(product.priceQar));
  const [expanded, setExpanded] = useState(false);
  const [editorMounted, setEditorMounted] = useState(false);
  const [section, setSection] = useState<EditorSection>("general");
  const [photoBusy, setPhotoBusy] = useState(false);
  function openSection(next: EditorSection) { setSection(next); setEditorMounted(true); setExpanded(true); }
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
  const [categoryDirty, setCategoryDirty] = useState(false);
  const [generalDirty, setGeneralDirty] = useState(false);
  const [careDirty, setCareDirty] = useState(false);
  // Follow a price changed elsewhere, unless this card holds an unsaved one.
  const serverPrice = useRef(product.priceQar);
  useEffect(() => {
    const previous = String(serverPrice.current);
    serverPrice.current = product.priceQar;
    setPrice(current => current === previous ? String(product.priceQar) : current);
  }, [product.priceQar]);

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

  const priceDirty = price !== String(product.priceQar);
  const nameDirty = editingName && nameDraft !== ((cardLanguage === "ar" ? product.nameAr : product.name) ?? "");
  const unsaved = priceDirty || nameDirty || categoryDirty || generalDirty || careDirty;
  const hold = unsaved || photoBusy || expanded || editorOpen || editingName || save.isPending || nameSave.isPending || Boolean(fieldErrors.priceQar || fieldErrors.published);
  useEffect(() => { onDirtyChange(product.id, unsaved); }, [product.id, unsaved, onDirtyChange]);
  useEffect(() => () => onDirtyChange(product.id, false), [product.id, onDirtyChange]);
  useEffect(() => { onHoldChange(product.id, hold); }, [product.id, hold, onHoldChange]);
  useEffect(() => () => onHoldChange(product.id, false), [product.id, onHoldChange]);

  // Nothing is written while typing: the price is saved only by its Save button or Enter.
  function savePrice(event: FormEvent) {
    event.preventDefault();
    if (save.isPending || !priceDirty) return;
    const value = Number(price);
    if (price.trim() === "" || !Number.isInteger(value) || value < 0) {
      setFieldErrors((errors) => ({ ...errors, priceQar: `${t.price.replace(/\s*\(.*\)$/, "")} ${t.invalid}` }));
      return;
    }
    setFieldErrors((errors) => ({ ...errors, priceQar: undefined }));
    save.mutate({ priceQar: value });
  }
  const resetPrice = () => { setPrice(String(product.priceQar)); setFieldErrors((errors) => ({ ...errors, priceQar: undefined })); };

  const togglePublished = () => save.mutate({ published: !isPublished });

  // Closing keeps what was typed, but asks first so it is not forgotten.
  function closeEditor() {
    if (unsaved && !window.confirm(adminIsArabic ? "توجد تغييرات غير محفوظة. هل تريد الإغلاق؟ ستبقى على البطاقة دون حفظ." : "You have unsaved changes. Close anyway? They stay on this card, unsaved.")) return;
    setExpanded(false);
    // Keep the chosen language while something typed in it is still unsaved.
    if (!unsaved) setCardLanguage(null);
  }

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
  const photoCount = product.photos?.length || (product.image ? 1 : 0);
  const mainPhoto = product.photos?.[0] ?? product.image;
  const sectionLabels = adminIsArabic ? { general: "عام", media: "الصور", care: "العناية" } : { general: "General", media: "Media", care: "Care" };
  const chooseLanguage = (next: SiteLanguage) => { if (!editingName) setCardLanguage(next); };
  const languageSelector = <div className="segmented segmented--small admin-product-language" role="group" aria-label={`${product.name} ${t.cardLanguage}`}>
    <button type="button" aria-pressed={!isArabic} disabled={editingName} onClick={() => chooseLanguage("en")}>EN</button>
    <button type="button" aria-pressed={isArabic} disabled={editingName} onClick={() => chooseLanguage("ar")} lang="ar">عربي</button>
  </div>;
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
      <div className="admin-product-card__media">
        <button type="button" className="admin-product-card__photo-shortcut" aria-label={`${adminIsArabic ? "إدارة الصور" : "Manage photos for"} ${product.name}`} onClick={() => openSection("media")}>
          {mainPhoto ? <FallbackImage className="admin-product-card__image" src={mainPhoto.url} alt={mainPhoto.altText} /> : <ProductImagePlaceholder className="admin-product-card__image" />}
          <span className="admin-product-card__count">
            <span aria-hidden="true">{photoCount} / {MAX_PRODUCT_PHOTOS}</span>
            <span className="sr-only">{photosShort ?? (adminIsArabic ? `${photoCount} من ${MAX_PRODUCT_PHOTOS} صور` : `${photoCount} of ${MAX_PRODUCT_PHOTOS} photos`)}</span>
            {!mainPhoto ? <span>{adminIsArabic ? "إضافة صورة" : "Add photo"}</span> : null}
          </span>
        </button>
        {/* The badge is the publish switch: Published ⇄ Unpublished. */}
        <button type="button" className={`admin-product-status-pill admin-product-status-pill--${isPublished ? "published" : "draft"}`} aria-pressed={isPublished} title={isPublished ? t.unpublish : t.publish} disabled={save.isPending} onClick={togglePublished}>
          <span className="admin-product-status-pill__face">{isPublished ? t.published : t.draft}</span>
        </button>
        {/* Flags are small marks on the photo; the full wording is read out here and shown in the open editor. */}
        {product.needsReview || unpriced || missingArabic || product.featured ? (
          <div className="admin-product-card__marks">
            {product.needsReview ? <button type="button" className="admin-mark admin-mark--review" title={product.reviewNote ?? undefined} aria-label={adminIsArabic ? `ملاحظة المراجعة: ${product.name}` : `Review note for ${product.name}`} onClick={() => openSection("general")}>{adminIsArabic ? "يحتاج مراجعة" : "Needs review"}</button> : null}
            {unpriced ? <span className="admin-mark admin-mark--review" title={unpricedText}>{adminIsArabic ? "بلا سعر" : "No price"}</span> : null}
            {missingArabic ? <span className="admin-mark admin-mark--review" title={t.noArabic}>{adminIsArabic ? "بلا عربية" : "No Arabic"}</span> : null}
            {product.featured ? <span className="admin-mark">{adminIsArabic ? "مميز" : "Featured"}</span> : null}
          </div>
        ) : null}
      </div>

      <div className="admin-product-card__identity">
        <div className="admin-product-card__heading">
          <div className="admin-product-card__title" lang={cardLanguage}>
            {editingName ? <form className="admin-product-inline-name" onSubmit={event => { event.preventDefault(); const value = nameDraft.trim(); if (value.length < 2) return; nameSave.mutate(isArabic ? { nameAr: value } : { name: value }); }}>
              <label><span className="sr-only">{adminIsArabic ? "اسم المنتج" : "Product name"}</span><input dir={isArabic ? "rtl" : "ltr"} autoFocus required minLength={2} maxLength={120} value={nameDraft} onChange={event => setNameDraft(event.target.value)} /></label>
              <div className="admin-product-inline-actions"><button type="submit" className="primary-button" disabled={nameSave.isPending}>{adminIsArabic ? "حفظ" : "Save"}</button><button type="button" className="primary-button primary-button--secondary" disabled={nameSave.isPending} onClick={() => { setEditingName(false); setNameError(""); }}>{adminIsArabic ? "إلغاء" : "Cancel"}</button></div>
              {nameError ? <p role="alert">{nameError}</p> : null}
            </form> : <h2 className="admin-product-card__name"><button type="button" className="admin-product-name-trigger" title={adminIsArabic ? "تعديل الاسم" : "Edit name"} onClick={() => { nameSave.reset(); setNameDraft(isArabic ? product.nameAr ?? "" : product.name); setEditingName(true); }}><bdi>{shownName}</bdi></button></h2>}
          </div>
          <form className={`admin-product-card__price${priceDirty ? " is-dirty" : ""}`} onSubmit={savePrice}>
            <label className="admin-product-card__field">
              <span className="sr-only">{t.price}</span>
              <input type="number" min="0" step="1" style={{ width: `${Math.max(2, price.length) + 1.5}ch` }} aria-label={`${product.name} price`} aria-invalid={Boolean(fieldErrors.priceQar)} value={price} onChange={(event) => { setPrice(event.target.value); setFieldErrors((errors) => ({ ...errors, priceQar: undefined })); }} onKeyDown={(event) => { if (event.key === "Escape") resetPrice(); }} />
              <span aria-hidden="true">QAR</span>
            </label>
            {priceDirty ? <div className="admin-product-inline-actions">
              <button type="submit" className="primary-button" aria-label={adminIsArabic ? `حفظ سعر ${product.name}` : `Save price for ${product.name}`} disabled={save.isPending}>{adminIsArabic ? "حفظ" : "Save"}</button>
              <button type="button" className="primary-button primary-button--secondary" aria-label={adminIsArabic ? `إلغاء تغيير سعر ${product.name}` : `Cancel price change for ${product.name}`} disabled={save.isPending} onClick={resetPrice}>{adminIsArabic ? "إلغاء" : "Cancel"}</button>
            </div> : null}
          </form>
        </div>
        <ProductCategoryEditor productId={product.id} label={shownCategory} sortOrder={product.categorySortOrder} ownerPriority={product.categoryOwnerPriority} onDirtyChange={setCategoryDirty} />
        {unsaved ? <p className="admin-product-card__unsaved">{adminIsArabic ? "تغييرات غير محفوظة" : "Unsaved changes"}</p> : null}
        <div aria-live="polite" className="admin-product-save-status">{statusText}</div>
        {remove.isError ? <p role="alert" className="admin-product-delete-error">{remove.error instanceof ApiClientError && remove.error.code === "PRODUCT_HAS_ORDERS" ? t.hasOrders : t.removeFail}</p> : null}
        {isPublished && linkMessage ? <p role="status" className="admin-product-link-status">{linkMessage}</p> : null}
      </div>

      <div className="admin-product-card__top">
        <div className="admin-product-links">
          {isPublished ? <>
            <a className="admin-card-icon" href={productPath} target="_blank" rel="noopener noreferrer" aria-label={adminIsArabic ? "عرض المنتج" : "View product"} title={adminIsArabic ? "عرض المنتج" : "View product"}><AdminIcon name="view" /></a>
            <button type="button" className="admin-card-icon" aria-label={adminIsArabic ? "نسخ الرابط" : "Copy link"} title={adminIsArabic ? "نسخ الرابط" : "Copy link"} onClick={() => void copyLink()}><AdminIcon name="copy" /></button>
          </> : null}
        </div>
        <details className="admin-product-card__menu" onKeyDown={event => { if (event.key === "Escape") event.currentTarget.open = false; }}>
          <summary aria-label={adminIsArabic ? `خيارات أخرى لـ ${product.name}` : `More options for ${product.name}`}><AdminIcon name="more" /></summary>
          <button type="button" className="admin-product-card__delete" disabled={remove.isPending || photoBusy} onClick={event => { const menu = event.currentTarget.closest("details"); if (menu) menu.open = false; handleDelete(); }}>
            {remove.isPending ? t.removing : t.remove}
          </button>
        </details>
        <button type="button" className="admin-product-card__expand" disabled={photoBusy} aria-expanded={expanded} aria-controls={`product-controls-${product.id}`} aria-label={`${adminIsArabic ? (expanded ? "طي خيارات" : "توسيع خيارات") : (expanded ? "Collapse options for" : "Expand options for")} ${product.name}`} onClick={() => { if (expanded) closeEditor(); else openSection("general"); }}>
          <span>{adminIsArabic ? (expanded ? "إغلاق" : "تعديل") : (expanded ? "Close" : "Edit")}</span>
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="m4 7 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </div>

      <div className="admin-product-card__body" hidden={!expanded}>
        <div id={`product-controls-${product.id}`} className="admin-product-card__expanded" hidden={!expanded}>
          <div className="admin-product-toolbar">
            <div className="segmented admin-product-sections" role="group" aria-label={adminIsArabic ? "أقسام تعديل المنتج" : "Product editor sections"}>
              {(Object.keys(sectionLabels) as EditorSection[]).map(key => <button key={key} type="button" aria-pressed={section === key} disabled={photoBusy && key !== "media"} aria-controls={`product-${product.id}-${key}`} aria-label={sectionLabels[key]} onClick={() => setSection(key)}>{sectionLabels[key]}{key === "media" ? <span className="admin-product-sections__count" aria-hidden="true"> {photoCount}/{MAX_PRODUCT_PHOTOS}</span> : null}</button>)}
            </div>
            {section !== "media" ? languageSelector : null}
          </div>
          {product.needsReview || unpriced || missingArabic ? (
            <div className="admin-product-card__notes">
              {product.needsReview ? <p className="admin-flag admin-flag--review">{adminIsArabic ? "يحتاج مراجعة" : "Needs review"}{product.reviewNote ? `: ${product.reviewNote}` : ""}</p> : null}
              {unpriced ? <p className="admin-flag admin-flag--warning" role="note">{unpricedText}</p> : null}
              {missingArabic ? <p className="admin-product-card__hint">{t.noArabic}</p> : null}
            </div>
          ) : null}
        {editorMounted ? <>
          <section id={`product-${product.id}-general`} className="admin-product-panel" aria-label={sectionLabels.general} hidden={section !== "general"}>
            <ProductDetailsEditor product={product} language={cardLanguage} section="general" onDirtyChange={setGeneralDirty} />
          </section>
          <section id={`product-${product.id}-media`} className="admin-product-panel" aria-label={sectionLabels.media} hidden={section !== "media"}>
            <ProductPhotosEditor product={product} onBusyChange={setPhotoBusy} onSaved={updated => { applyUpdate(updated); if (Boolean(product.image) !== Boolean(updated.image)) void queryClient.invalidateQueries({ queryKey: ["admin", "products", "page"] }); }} onStale={() => void queryClient.invalidateQueries({ queryKey: ["admin", "products"] })} />
          </section>
          <section id={`product-${product.id}-care`} className="admin-product-panel" aria-label={sectionLabels.care} hidden={section !== "care"}>
            <ProductDetailsEditor product={product} language={cardLanguage} section="care" onDirtyChange={setCareDirty} />
          </section>
        </> : null}
        </div>
      </div>
    </li>
  );
}

function NewPlantRouteGuard({ dirty, cards, busy, isArabic }: { dirty: boolean; cards: boolean; busy: boolean; isArabic: boolean }) {
  const blocker = useBlocker(dirty || busy);
  if (blocker.state !== "blocked") return null;
  return <div className="blog-editor__warning" role="alertdialog" aria-labelledby="new-plant-unsaved-title">
    <h3 id="new-plant-unsaved-title">{cards ? (isArabic ? "تغييرات غير محفوظة" : "Unsaved product changes") : isArabic ? "تغييرات نبات غير محفوظة" : "Unsaved new plant"}</h3>
    <p>{isArabic ? "يمكنك متابعة التعديل أو تجاهل المسودة. لا تغادر أثناء الرفع." : "Keep editing or discard the draft. Do not leave during an upload."}</p>
    <button type="button" autoFocus onClick={() => blocker.reset()}>{isArabic ? "متابعة التعديل" : "Keep editing"}</button>
    <button type="button" disabled={busy} onClick={() => blocker.proceed()}>{isArabic ? "تجاهل التغييرات" : "Discard changes"}</button>
  </div>;
}
export function AdminProductsPage({ guardNavigation = false }: { guardNavigation?: boolean } = {}) {
  const { content, isArabic } = useSiteLanguage();
  const t = isArabic ? { add: "إضافة نبات", name: "الاسم", arabicName: "الاسم العربي", slug: "الرابط المختصر", sku: "رمز المنتج", category: "الفئة", arabicCategory: "الفئة العربية", light: "الإضاءة (اختياري، اتركها فارغة للأحواض والتربة والإكسسوارات)", arabicLight: "الإضاءة بالعربية (اختياري)", price: "السعر (ر.ق)", description: "الوصف", arabicDescription: "الوصف العربي", alt: "النص البديل للصورة", image: "صور النبات (اختيارية، من 1 إلى 3)", preview: (n: number) => `الصورة المحددة ${n}`, tooMany: "اختر 3 صور كحد أقصى.", sameTwice: "اخترت الصورة نفسها مرتين.", step: (n: number, total: number) => `جارٍ إضافة الصورة ${n} من ${total}…`, partial: "أُضيف النبات، لكن تعذر رفع بعض الصور. أضفها من بطاقة المنتج.", unpricedHint: "بسعر 0 ر.ق يُحفظ النبات غير منشور؛ وإذا نشرته يرى العملاء «السعر قريبًا» ولا يمكنهم طلبه.", adding: "جارٍ الإضافة…", product: "المنتج", status: "الحالة", loading: "جارٍ تحميل المنتجات…", loadError: "تعذر تحميل المنتجات.", addError: "تعذر إضافة النبات", newPlant: "نبات جديد", close: "إغلاق النموذج" } : { add: "Add plant", name: "Name", arabicName: "Arabic name", slug: "Slug", sku: "SKU", category: "Category", arabicCategory: "Arabic category", light: "Light (optional, leave empty for pots, soil and accessories)", arabicLight: "Arabic light (optional)", price: "Price (QAR)", description: "Description", arabicDescription: "Arabic description", alt: "Image alt text", image: "Plant photos (optional, 1 to 3)", preview: (n: number) => `Selected photo ${n}`, tooMany: "Choose at most 3 photos.", sameTwice: "The same photo was chosen twice.", step: (n: number, total: number) => `Adding photo ${n} of ${total}…`, partial: "The plant was added, but some photos could not be uploaded. Add them from the product card.", unpricedHint: "At 0 QAR the plant is saved unpublished; if you publish it, customers see \"Price coming soon\" and cannot order it.", adding: "Adding…", product: "Product", status: "Status", loading: "Loading products…", loadError: "Could not load products.", addError: "Could not add plant", newPlant: "New plant", close: "Close form" };
  const queryClient = useQueryClient();
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState("");
  const [careOpened, setCareOpened] = useState(false);
  // One ID for the plant being entered, kept across retries so a lost reply cannot create it twice.
  const requestId = useRef<string>("");
  const [careLanguage, setCareLanguage] = useState<SiteLanguage>(isArabic ? "ar" : "en");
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
  const [dirtyIds, setDirtyIds] = useState<Set<string>>(() => new Set());
  const onCardDirty = useCallback((id: string, isDirty: boolean) => setDirtyIds(current => {
    if (current.has(id) === isDirty) return current;
    const next = new Set(current); if (isDirty) next.add(id); else next.delete(id); return next;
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
    mutationFn: async ({ input: fields, files, framing }: { input: CreateAdminProductFields; files: File[]; framing: Record<number, CatalogueCrop | null> }) => {
      requestId.current ||= crypto.randomUUID();
      const input = { ...fields, requestId: requestId.current };
      // The earlier try saved a plant under another name: this may be a different plant, so keep the form.
      const otherPlant = (product: AdminProduct & { alreadyCreated?: boolean }) => Boolean(product.alreadyCreated) && product.name.trim().toLowerCase() !== fields.name.trim().toLowerCase();
      if (files.length === 0) {
        const product = await adminApi.createProduct(input);
        return { product, partial: false, kept: otherPlant(product), repeated: Boolean((product as { alreadyCreated?: boolean }).alreadyCreated) };
      }
      const progress = (n: number) => (step: PhotoProgress) => { if (step.step !== "saving") setCreateStep(t.step(n, files.length)); };
      let product = framing[0]
        ? await adminApi.createProductWithImage(input, files[0], undefined, progress(1), framing[0])
        : await adminApi.createProductWithImage(input, files[0], undefined, progress(1));
      putInList(product);
      const repeated = Boolean((product as { alreadyCreated?: boolean }).alreadyCreated);
      if (otherPlant(product)) return { product, partial: false, kept: true, repeated };
      // On a repeat, only the photos the saved plant does not have yet are added.
      const have = repeated ? Math.max(1, product.photos?.length ?? 1) : 1;
      for (const [index, file] of files.slice(1).entries()) {
        if (index + 1 < have) continue;
        try {
          product = framing[index + 1]
            ? await adminApi.addPhoto(product.id, file, input.imageAltText?.trim() || product.name, progress(index + 2), undefined, framing[index + 1])
            : await adminApi.addPhoto(product.id, file, input.imageAltText?.trim() || product.name, progress(index + 2));
          putInList(product);
        } catch {
          return { product, partial: true, kept: false, repeated };
        }
      }
      return { product, partial: false, kept: false, repeated };
    },
    onSuccess: ({ partial, kept, repeated, product }) => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "products"] });
      void queryClient.invalidateQueries({ queryKey: ["catalogue"] });
      void queryClient.invalidateQueries({ queryKey: ["catalog-filters"] });
      void queryClient.invalidateQueries({ queryKey: ["products"] });
      requestId.current = "";
      if (kept) {
        setCreateNotice("");
        setFormError(isArabic ? `سبق حفظ «${product.name}» في المحاولة السابقة. بقي النموذج كما هو؛ اضغط «إضافة نبات» مرة أخرى فقط إذا كان هذا نباتًا مختلفًا.` : `“${product.name}” was already saved by your earlier try. Your form is kept; press Add plant again only if this is a different plant.`);
        return;
      }
      setForm(emptyForm);
      setImageFiles([]);
      setImagePreviews([]); setCrops({}); setFramingIndex(null);
      if (imageInput.current) imageInput.current.value = "";
      setFormError(partial ? t.partial : "");
      setCreateNotice(partial ? "" : repeated ? (isArabic ? "سبق حفظ هذا النبات في المحاولة الأولى. أي تعديل بعدها لم يُطبّق؛ راجع بطاقته." : "This plant was already saved on your first try. Later changes to the form were not applied; check its card.") : (isArabic ? "تم إضافة النبات" : "Plant added successfully"));
    },
    onError: (error) => setFormError(withUploadCode(friendlyError(error, isArabic ? "ar" : "en"), error)),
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
        ...Object.fromEntries(CARE_KEYS.map(key => [key, form[key]?.trim() || undefined])),
        priceQar: Number(form.priceQar),
      },
    });
  }

  // Closing the form retains its draft; protect browser reload/close while work is unfinished.
  const dirty = JSON.stringify(form) !== JSON.stringify(emptyForm) || imageFiles.length > 0 || readingPhotos || create.isPending;
  const unsavedWork = dirty || dirtyIds.size > 0;
  useEffect(() => {
    if (!unsavedWork) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsavedWork]);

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

      {guardNavigation ? <NewPlantRouteGuard dirty={dirty || dirtyIds.size > 0} cards={dirtyIds.size > 0} busy={readingPhotos || create.isPending} isArabic={isArabic} /> : null}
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
          <label className="admin-product-form__full">{t.description}<textarea required minLength={10} value={form.description} onChange={(event) => updateField("description", event.target.value)} /></label>
          <label className="admin-product-form__full">{t.arabicDescription}<textarea dir="rtl" required minLength={10} value={form.descriptionAr} onChange={(event) => updateField("descriptionAr", event.target.value)} /></label>
          <label>{t.image}<input ref={imageInput} type="file" multiple disabled={create.isPending || framingIndex !== null} accept={acceptedPhotoTypes()} onChange={(event) => void readImages([...(event.target.files ?? [])])} /><span className="admin-product-form__hint">{isArabic ? "اختيارية؛ يمكن إضافة الصور لاحقًا." : "Optional; photographs can be added later."}</span></label>
        </div>
        <details className="admin-product-form__care" onToggle={event => { if (event.currentTarget.open) setCareOpened(true); }}><summary>{isArabic ? "العناية بالنبات (اختياري)" : "Plant care (optional)"}</summary>
          {careOpened ? <CareTemplateBar isArabic={isArabic} values={Object.fromEntries(CARE_KEYS.map(key => [key, form[key] ?? ""]))}
            onApply={patch => { setCreateNotice(""); setForm(current => ({ ...current, ...patch })); }} /> : null}
          <div className="segmented segmented--small admin-product-language" role="group" aria-label={isArabic ? "لغة حقول العناية" : "Care fields language"}>
            <button type="button" aria-pressed={careLanguage === "en"} onClick={() => setCareLanguage("en")}>EN</button>
            <button type="button" aria-pressed={careLanguage === "ar"} onClick={() => setCareLanguage("ar")} lang="ar">عربي</button>
          </div>
          <div className="admin-product-form__grid">
            {CARE_KEYS.filter(key => key !== "light" && key !== "lightAr" && (key === "careLevel" || key.endsWith("Ar") === (careLanguage === "ar"))).map(key => key === "careLevel"
              ? <label key={key}>{careFieldLabel(key, isArabic)}<select value={form.careLevel ?? ""} onChange={event => updateField("careLevel", event.target.value)}><option value="">{isArabic ? "غير محدد" : "Not set"}</option><option value="easy">{isArabic ? "سهل" : "Easy"}</option><option value="moderate">{isArabic ? "متوسط" : "Moderate"}</option><option value="demanding">{isArabic ? "يحتاج عناية" : "Needs attention"}</option></select></label>
              : <label key={key}>{careFieldLabel(key, isArabic)}<input minLength={2} dir={key.endsWith("Ar") ? "rtl" : "ltr"} maxLength={key.startsWith("handlingNote") ? 300 : key.startsWith("watering") ? 250 : 200} value={form[key] ?? ""} onChange={event => updateField(key, event.target.value)} /></label>)}
          </div>
        </details>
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
            <button type="button" className="product-filters__toggle" aria-label={`${isArabic ? "عوامل التصفية" : "Filters"} (${activeCount})`} aria-expanded={filtersOpen} aria-controls="product-filter-options" onClick={() => setFiltersOpen(value => !value)}>
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7h10M18 7h2M4 17h4M12 17h8M16 4.5v5M10 14.500v5" /></svg>
              <span>{isArabic ? "عوامل التصفية" : "Filters"}</span>
              {activeCount ? <span className="product-filters__count">{activeCount}</span> : null}
            </button>
          </div>
          <div className="product-filters__category">
            <label>{isArabic ? "التصنيف" : "Category"}<select value={parent} onChange={event => changeFilters({ category: event.target.value || undefined })}><option value="">{isArabic ? "كل التصنيفات" : "All categories"}</option>{SHOP_CATEGORIES.filter(c => !c.parent).map(c => <option key={c.key} value={c.key}>{isArabic ? c.ar : c.en}</option>)}<option value="uncategorized">{isArabic ? "بلا تصنيف" : "No category"}</option></select></label>
            {children.length ? <label>{isArabic ? "التصنيف الفرعي" : "Subcategory"}<select value={filters.category === parent ? "" : filters.category ?? ""} onChange={event => changeFilters({ category: event.target.value || parent })}><option value="">{isArabic ? "كل التصنيفات الفرعية" : "All subcategories"}</option>{children.map(c => <option key={c.key} value={c.key}>{isArabic ? c.ar : c.en}{c.key === "rare-exotic-plants" ? (isArabic ? " (قد يكون فارغاً)" : " (may be empty)") : ""}</option>)}</select></label> : null}
            <div className="product-filters__summary"><span aria-live="polite">{products.isPlaceholderData ? (isArabic ? "جارٍ تحديث النتائج…" : "Updating results…") : products.data ? (isArabic ? `المنتجات المطابقة: ${products.data.totalItems}` : `${products.data.totalItems} matching products`) : ""}</span><button type="button" className="product-filters__clear" onClick={clearFilters} disabled={!activeCount && !priceChoice}>{isArabic ? "مسح عوامل التصفية" : "Clear filters"}</button></div>
          </div>
          <div id="product-filter-options" className="product-filters__grid" hidden={!filtersOpen}>
            <label>{isArabic ? "حالة النشر" : "Publication"}<select value={filters.publication ?? ""} onChange={e => changeFilters({ publication: (e.target.value || undefined) as ProductPageParams["publication"] })}><option value="">{isArabic ? "الكل" : "All"}</option><option value="published">{isArabic ? "منشور" : "Published"}</option><option value="unpublished">{isArabic ? "غير منشور" : "Unpublished"}</option></select></label>
            <label>{isArabic ? "الصور" : "Photos"}<select value={filters.photo ?? ""} onChange={e => changeFilters({ photo: (e.target.value || undefined) as ProductPageParams["photo"] })}><option value="">{isArabic ? "الكل" : "Any"}</option><option value="missing">{isArabic ? "بلا صورة" : "No photo"}</option><option value="present">{isArabic ? "لديه صورة" : "Has photo"}</option></select></label>
            <label>{isArabic ? "السعر" : "Price"}<select value={priceChoice} onChange={e => selectPrice(e.target.value)}><option value="">{isArabic ? "الكل" : "Any"}</option><option value="unset">{isArabic ? "السعر غير محدد" : "Price not set"}</option><option value="10">{isArabic ? "10 ر.ق للمراجعة" : "10 QAR review"}</option><option value="99">{isArabic ? "99 ر.ق للمراجعة" : "99 QAR review"}</option><option value="candidates">{isArabic ? "10 أو 99 ر.ق للمراجعة" : "Possible temporary (10 or 99 QAR)"}</option><option value="under">{isArabic ? "أقل من 100 ر.ق" : "Under 100 QAR"}</option><option value="custom">{isArabic ? "نطاق مخصص" : "Custom range"}</option></select></label>
            {priceChoice === "custom" ? <div className="product-filters__range"><label>{isArabic ? "الحد الأدنى (ر.ق)" : "Minimum (QAR)"}<input inputMode="numeric" value={minDraft} aria-invalid={priceError} onChange={e => setMinDraft(e.target.value)} /></label><label>{isArabic ? "الحد الأقصى (ر.ق)" : "Maximum (QAR)"}<input inputMode="numeric" value={maxDraft} aria-invalid={priceError} onChange={e => setMaxDraft(e.target.value)} /></label><button type="button" className="product-filters__apply" onClick={applyRange}>{isArabic ? "تطبيق" : "Apply"}</button>{priceError ? <p role="alert">{isArabic ? "أدخل نطاقاً صحيحاً بأعداد صحيحة غير سالبة." : "Enter a valid range of non-negative whole numbers."}</p> : null}</div> : null}
            <label>{isArabic ? "النص العربي" : "Arabic"}<select value={filters.arabic ?? ""} onChange={e => changeFilters({ arabic: (e.target.value || undefined) as ProductPageParams["arabic"] })}><option value="">{isArabic ? "الكل" : "Any"}</option><option value="missing-any">{isArabic ? "اسم أو وصف ناقص" : "Missing Arabic name or description"}</option><option value="missing-name">{isArabic ? "الاسم ناقص" : "Missing Arabic name"}</option><option value="missing-description">{isArabic ? "الوصف ناقص" : "Missing Arabic description"}</option></select></label>
            <label className="product-filters__check"><input type="checkbox" checked={!!filters.review} onChange={e => changeFilters({ review: e.target.checked ? "required" : undefined })} />{isArabic ? "يحتاج مراجعة" : "Needs review"}</label>
            <label className="product-filters__check"><input type="checkbox" checked={!!filters.featured} onChange={e => changeFilters({ featured: e.target.checked ? "true" : undefined })} />{isArabic ? "مميز" : "Featured"}</label>
          </div>
        </div>

        {retainedProducts.length ? <p role="status">{isArabic ? "تظل المنتجات قيد التعديل ظاهرة حتى تنتهي من تعديلها، ولا تُحتسب ضمن النتائج المطابقة." : "Products being edited remain visible until editing is finished; they are not included in the matching count."}</p> : null}
        <ul className="admin-product-list" aria-busy={products.isFetching || undefined}>
          {filteredProducts.map((product) => <ProductRow key={product.id} product={product} onHoldChange={onHoldChange} onDirtyChange={onCardDirty} />)}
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
