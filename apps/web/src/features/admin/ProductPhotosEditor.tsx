import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { FallbackImage } from "../../components/FallbackImage";
import { ProductImagePlaceholder } from "../../components/ProductImagePlaceholder";
import { ApiClientError } from "../../lib/api-error";
import { friendlyError } from "../../lib/friendly-error";
import { useSiteLanguage } from "../../app/providers";
import { MAX_PRODUCT_PHOTOS, adminApi, photoFingerprint, type AdminPhoto, type AdminProduct, type PhotoProgress } from "./admin-api";
import { acceptedPhotoTypes, imageProblem } from "./product-photo-files";
import { PhotoFramingEditor } from "./PhotoFramingEditor";
import type { CatalogueCrop } from "../../../../api/src/lib/photo-framing";

// A product's photographs in admin: up to three, the first is the main one. Choose a photo in the strip to see it
// large and act on it (make main, move, replace, remove, describe); empty slots add a photo; photos can also be
// dragged into a new order. Each change is saved on its own and the card shows the product as the server returns it.
const copy = {
  en: {
    photos: "Photos", photo: (n: number, total: number) => `Photo ${n} of ${total}`, main: "Main", add: "Add photo", makeMain: "Make main",
    earlier: "Move earlier", later: "Move later", replace: "Replace", remove: "Remove", removeAsk: "Remove this photo?", yes: "Yes, remove", no: "Keep",
    describe: "Photo description", save: "Save", preparing: "Preparing the photo…", uploading: (done: number, total: number) => `Uploading size ${done + 1} of ${total}…`,
    saving: "Saving…", duplicate: "This photo is already on this product.", limit: `A product can have up to ${MAX_PRODUCT_PHOTOS} photos.`, last: "A product needs at least one photo. Replace it instead.",
    changed: "The photos changed in the meantime. The latest version is shown; try again.", saved: "Saved", missing: (n: number) => `${n} of ${MAX_PRODUCT_PHOTOS} photos`,
    describeShort: "Describe the photo in 2 to 200 characters.",
  },
  ar: {
    photos: "الصور", photo: (n: number, total: number) => `الصورة ${n} من ${total}`, main: "الرئيسية", add: "إضافة صورة", makeMain: "اجعلها الرئيسية",
    earlier: "تقديم", later: "تأخير", replace: "استبدال", remove: "حذف", removeAsk: "حذف هذه الصورة؟", yes: "نعم، احذف", no: "إبقاء",
    describe: "وصف الصورة", save: "حفظ", preparing: "جارٍ تجهيز الصورة…", uploading: (done: number, total: number) => `جارٍ رفع الحجم ${done + 1} من ${total}…`,
    saving: "جارٍ الحفظ…", duplicate: "هذه الصورة موجودة بالفعل لهذا المنتج.", limit: `يمكن أن يكون للمنتج ${MAX_PRODUCT_PHOTOS} صور كحد أقصى.`, last: "يحتاج المنتج إلى صورة واحدة على الأقل. استبدلها بدلًا من ذلك.",
    changed: "تغيّرت الصور في الأثناء. تظهر الآن أحدث نسخة؛ حاول مرة أخرى.", saved: "تم الحفظ", missing: (n: number) => `${n} من ${MAX_PRODUCT_PHOTOS} صور`,
    describeShort: "صف الصورة في 2 إلى 200 حرف.",
  },
} as const;

type Action =
  | { kind: "add"; file: File }
  | { kind: "replace"; key: string; file: File }
  | { kind: "remove"; key: string }
  | { kind: "order"; keys: string[] }
  | { kind: "frame"; key: string; crop: CatalogueCrop | null; expectedCrop: string | null }
  | { kind: "describe"; key: string; altText: string };

export function ProductPhotosEditor({ product, onSaved, onStale, identity, showDescription = true, onBusyChange }: { product: AdminProduct; onSaved: (product: AdminProduct) => void; onStale: () => void; identity?: ReactNode; showDescription?: boolean; onBusyChange?: (busy: boolean) => void }) {
  const { isArabic } = useSiteLanguage();
  const t = copy[isArabic ? "ar" : "en"];
  const photos: AdminPhoto[] = product.photos?.length ? product.photos : product.image ? [{ key: "", url: product.image.url, detailUrl: null, altText: product.image.altText, width: null, height: null, contentHash: null }] : [];
  const identityOf = (photo: AdminPhoto | undefined) => photo ? photo.key || photo.url : null;
  const [selection, setSelection] = useState(() => ({ key: identityOf(photos[0]), index: 0 }));
  const keyedIndex = photos.findIndex(photo => identityOf(photo) === selection.key);
  const selected = keyedIndex >= 0 ? keyedIndex : Math.min(selection.index, Math.max(0, photos.length - 1));
  function select(index: number) { setSelection({ key: identityOf(photos[index]), index }); }
  const choosingRef = useRef(false);
  const [choosing, setChoosing] = useState(false);
  const [progress, setProgress] = useState<PhotoProgress | null>(null);
  const [problem, setProblem] = useState("");
  const [notice, setNotice] = useState("");
  const [asking, setAsking] = useState(false);
  const [framing, setFraming] = useState<AdminPhoto | null>(null);
  const [altText, setAltText] = useState(photos[0]?.altText ?? "");
  const [dragging, setDragging] = useState<number | null>(null);
  const addInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const current = photos[Math.min(selected, photos.length - 1)];

  // Keep the same photo after an external reorder; if it disappears, select the
  // nearest surviving slot. Use the actual key, not only the length of the list.
  const currentIdentity = identityOf(current);
  useEffect(() => { setSelection(previous => previous.key === currentIdentity && previous.index === selected ? previous : { key: currentIdentity, index: selected }); }, [currentIdentity, selected]);
  useEffect(() => { setAltText(current?.altText ?? ""); setAsking(false); }, [current?.key, current?.altText]);

  const run = useMutation({
    mutationFn: (action: Action) => {
      const alt = current?.altText || product.name;
      switch (action.kind) {
        case "add": return adminApi.addPhoto(product.id, action.file, product.name, setProgress);
        case "replace": return adminApi.replacePhoto(product.id, action.key, action.file, alt, setProgress);
        case "remove": return adminApi.removePhoto(product.id, action.key);
        case "order": return adminApi.reorderPhotos(product.id, action.keys);
        case "describe": return adminApi.describePhoto(product.id, action.key, action.altText);
        case "frame": return adminApi.framePhoto(product.id, action.key, action.crop, action.expectedCrop);
      }
    },
    scope: { id: `admin-product-photos-${product.id}` },
    onMutate: () => { setProblem(""); setNotice(""); },
    onSuccess: (updated, action) => {
      onSaved(updated);
      setNotice(action.kind === "frame" ? (isArabic ? "تم حفظ التأطير" : "Framing saved") : (isArabic ? "تم حفظ تغييرات الصور" : "Photo changes saved"));
      if (action.kind === "frame") setFraming(null);
      if (action.kind === "add" || action.kind === "remove" || action.kind === "replace" || action.kind === "order") {
        const next = updated.photos ?? [];
        const kept = next.findIndex(photo => identityOf(photo) === identityOf(current));
        const index = action.kind === "add" ? Math.max(0, next.length - 1) : kept >= 0 ? kept : Math.min(selected, Math.max(0, next.length - 1));
        setSelection({ key: identityOf(next[index]), index });
      }
    },
    onError: (error) => {
      if (error instanceof ApiClientError) {
        if (error.code === "DUPLICATE_PHOTO") return setProblem(t.duplicate);
        if (error.code === "PHOTO_LIMIT") return setProblem(t.limit);
        if (error.code === "LAST_PHOTO") return setProblem(t.last);
        if (error.code === "PHOTOS_CHANGED" || error.code === "PHOTO_NOT_FOUND") { setFraming(null); onStale(); return setProblem(t.changed); }
      }
      setProblem(friendlyError(error, isArabic ? "ar" : "en"));
    },
    onSettled: () => setProgress(null),
  });
  const saving = choosing || run.isPending;
  const busy = saving || Boolean(framing);
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);

  async function choose(file: File | undefined, kind: "add" | "replace") {
    if (addInput.current) addInput.current.value = "";
    if (replaceInput.current) replaceInput.current.value = "";
    if (!file || choosingRef.current || run.isPending) return;
    const issue = imageProblem(file, isArabic);
    if (issue) return setProblem(issue);
    if (kind === "replace" && !current?.key) return;
    // Lock the editor before asynchronous hashing, not only once the upload starts.
    choosingRef.current = true;
    setChoosing(true);
    setProblem(""); setNotice("");
    try {
      const fingerprint = await photoFingerprint(file);
      if (fingerprint && photos.some((photo, index) => photo.contentHash === fingerprint && !(kind === "replace" && index === selected))) return setProblem(t.duplicate);
      await run.mutateAsync(kind === "add" ? { kind: "add", file } : { kind: "replace", key: current.key, file });
    } catch { /* mutation onError owns the user-visible message */ }
    finally { choosingRef.current = false; setChoosing(false); }
  }

  const move = (from: number, to: number) => {
    if (choosingRef.current || run.isPending || to < 0 || to >= photos.length || from === to) return;
    const keys = photos.map((photo) => photo.key);
    const [key] = keys.splice(from, 1);
    keys.splice(to, 0, key);
    run.mutate({ kind: "order", keys });
  };

  const onDrop = (event: DragEvent<HTMLLIElement>, index: number) => {
    event.preventDefault();
    if (dragging !== null) move(dragging, index);
    setDragging(null);
  };

  const status = (choosing && !run.isPending) || progress?.step === "preparing" ? t.preparing : progress?.step === "uploading" ? t.uploading(progress.done, progress.total) : progress?.step === "saving" || saving ? t.saving : "";
  const editable = photos.length > 0 && Boolean(current?.key);

  return (
    <div className="admin-photos" data-testid="product-photos-editor">
      <div className={`admin-photos__main${saving ? " is-busy" : ""}`}>
        {current ? (
          <FallbackImage className="admin-product-card__image" src={current.detailUrl ?? current.url} alt={current.altText ?? ""} />
        ) : (
          <ProductImagePlaceholder className="admin-product-card__image" />
        )}
        {status ? <span className="admin-photos__status" role="status">{status}</span> : null}
      </div>

      {photos.length > 0 ? (
        <div className="admin-photos__navigation" role="group" aria-label={t.photos}>
          <button type="button" disabled={busy || selected <= 0} aria-label={isArabic ? "الصورة السابقة" : "Previous photo"} onClick={() => select(Math.max(0, selected - 1))}>
            <span aria-hidden="true">‹</span>
          </button>
          <span aria-live="polite">{t.photo(selected + 1, photos.length)}</span>
          <button type="button" disabled={busy || selected >= photos.length - 1} aria-label={isArabic ? "الصورة التالية" : "Next photo"} onClick={() => select(Math.min(photos.length - 1, selected + 1))}>
            <span aria-hidden="true">›</span>
          </button>
        </div>
      ) : null}

      <ol className="admin-photos__strip" aria-label={`${product.name}: ${t.photos}`}>
        {photos.map((photo, index) => (
          <li
            key={photo.key || photo.url}
            className={`admin-photos__slot${dragging === index ? " is-dragging" : ""}`}
            draggable={editable && !busy && photos.length > 1}
            onDragStart={() => setDragging(index)}
            onDragEnd={() => setDragging(null)}
            onDragOver={(event) => { if (dragging !== null) event.preventDefault(); }}
            onDrop={(event) => onDrop(event, index)}
          >
            <button
              type="button"
              className="admin-photos__thumb"
              disabled={busy}
              aria-pressed={index === selected}
              aria-label={`${t.photo(index + 1, photos.length)}${index === 0 ? ` (${t.main})` : ""}`}
              onClick={() => select(index)}
            >
              <img src={photo.url} alt="" width={64} height={64} loading="lazy" decoding="async" draggable={false} />
            </button>
            {index === 0 ? <span className="admin-photos__badge">{t.main}</span> : null}
          </li>
        ))}
        {Array.from({ length: Math.max(0, MAX_PRODUCT_PHOTOS - photos.length) }, (_, index) => (
          <li key={`empty-${index}`} className="admin-photos__slot">
            <button type="button" className="admin-photos__add" disabled={busy} onClick={() => addInput.current?.click()} aria-label={`${t.add} (${product.name})`}>
              <span aria-hidden="true">+</span>
              <span>{t.add}</span>
            </button>
          </li>
        ))}
      </ol>
      <input ref={addInput} type="file" hidden accept={acceptedPhotoTypes()} aria-label={`${product.name}: ${t.add}`} onChange={(event) => void choose(event.target.files?.[0], "add")} />
      <input ref={replaceInput} type="file" hidden accept={acceptedPhotoTypes()} aria-label={`${product.name}: ${t.replace}`} onChange={(event) => void choose(event.target.files?.[0], "replace")} />

      {editable ? (
        <>
          <div className="admin-photos__actions" role="group" aria-label={t.photo(selected + 1, photos.length)}>
            <button type="button" disabled={busy} onClick={() => { setProblem(""); setFraming(current); }}>{isArabic ? "ضبط صورة البطاقة" : "Adjust card photo"}</button>
            <button type="button" disabled={busy || selected === 0} title={t.makeMain} aria-label={t.makeMain} onClick={() => move(selected, 0)}><span aria-hidden="true">★</span></button>
            <button type="button" disabled={busy || selected === 0} title={t.earlier} aria-label={t.earlier} onClick={() => move(selected, selected - 1)}><span aria-hidden="true">←</span></button>
            <button type="button" disabled={busy || selected >= photos.length - 1} title={t.later} aria-label={t.later} onClick={() => move(selected, selected + 1)}><span aria-hidden="true">→</span></button>
            <button type="button" disabled={busy} onClick={() => replaceInput.current?.click()}>{t.replace}</button>
            <button type="button" className="admin-photos__remove" title={t.remove} aria-label={t.remove} disabled={busy || photos.length <= 1} onClick={() => setAsking(true)}><span aria-hidden="true">✕</span></button>
          </div>
          {asking ? (
            <div className="admin-photos__confirm" role="group" aria-label={t.removeAsk}>
              <span>{t.removeAsk}</span>
              <button type="button" onClick={() => setAsking(false)}>{t.no}</button>
              <button type="button" className="admin-photos__remove" disabled={busy} onClick={() => { setAsking(false); run.mutate({ kind: "remove", key: current.key }); }}>{t.yes}</button>
            </div>
          ) : null}
        </>
      ) : null}
      {framing ? <PhotoFramingEditor key={framing.key + framing.url} photo={framing} isArabic={isArabic} busy={saving}
        onCancel={() => { setFraming(null); setProblem(""); }}
        onSave={(crop, expectedCrop) => run.mutate({ kind: "frame", key: framing.key, crop, expectedCrop })} /> : null}
      {identity}
      {editable ? (
          <details className="admin-photos__description-options" hidden={!showDescription}>
            <summary>{isArabic ? "وصف الصورة وإمكانية الوصول" : "Photo accessibility"}</summary>
          <form
            className="admin-photos__describe"
            onSubmit={(event) => {
              event.preventDefault();
              if (choosingRef.current || run.isPending) return;
              const value = altText.trim();
              if (value.length < 2 || value.length > 200) return setProblem(t.describeShort);
              run.mutate({ kind: "describe", key: current.key, altText: value });
            }}
          >
            <label>
              <span>{t.describe}</span>
              <input value={altText} maxLength={200} onChange={(event) => setAltText(event.target.value)} />
            </label>
            <button type="submit" disabled={busy || altText.trim() === current.altText}>{t.save}</button>
          </form>
          </details>
      ) : null}
      {problem ? <p role="alert" className="admin-photos__error">{problem}</p> : notice && !saving ? <p role="status" className="admin-photos__saved">{notice}</p> : null}
    </div>
  );
}

/** "1 of 3 photos" on a product that has fewer than three. */
export function photosShortLabel(product: AdminProduct, isArabic: boolean): string | null {
  const count = product.photos?.length || (product.image ? 1 : 0);
  return count >= MAX_PRODUCT_PHOTOS ? null : copy[isArabic ? "ar" : "en"].missing(count);
}
