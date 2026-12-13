import { useRef, useState } from "react";
import { Cropper, ImageRestriction, type CropperRef, type CropperState } from "react-advanced-cropper";
import "react-advanced-cropper/dist/style.css";
import { catalogueCropStyle, readCatalogueCrop, type CatalogueCrop } from "../../../../api/src/lib/photo-framing";
import type { AdminPhoto } from "./admin-api";
export type PhotoFramingProps = {
  photo: AdminPhoto; isArabic: boolean; busy: boolean; draft?: boolean;
  onSave: (crop: CatalogueCrop | null, expectedCrop: string | null) => void;
  onCancel: () => void;
};
const squareStencil = { aspectRatio: 1, movable: false, resizable: true };
const squareLimits = (state: CropperState) => {
  const side = Math.min(state.imageSize.width, state.imageSize.height);
  return { minWidth: side / 10, minHeight: side / 10, maxWidth: Math.max(state.imageSize.width, state.imageSize.height), maxHeight: Math.max(state.imageSize.width, state.imageSize.height) };
};
/** Only the library owns gesture state. The persisted contract stays normalized and metadata-only. */
export default function AdvancedPhotoFramingEditor({ photo, isArabic, busy, draft = false, onSave, onCancel }: PhotoFramingProps) {
  const editor = useRef<CropperRef>(null);
  const opening = useRef(readCatalogueCrop(photo.catalogueCrop));
  const expected = useRef(photo.catalogueCrop ?? null);
  const interacting = useRef(false);
  const [crop, setCrop] = useState<CatalogueCrop | null>(opening.current);
  const current = useRef(crop);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  const initialCoordinates = useRef((state: CropperState) => {
    const { width, height } = state.imageSize;
    const c = opening.current;
    const side = Math.max(width, height);
    return c ? { left: c.x * width, top: c.y * height, width: c.width * width, height: c.height * height }
      : { left: (width - side) / 2, top: (height - side) / 2, width: side, height: side };
  });
  function capture(instance: CropperRef) {
    if (!interacting.current) return;
    const state = instance.getState(), coordinates = instance.getCoordinates({ round: false });
    if (!state || !coordinates) return;
    const value = { x: coordinates.left / state.imageSize.width, y: coordinates.top / state.imageSize.height,
      width: coordinates.width / state.imageSize.width, height: coordinates.height / state.imageSize.height };
    current.current = value; setCrop(value);
  }
  function zoom(factor: number) {
    if (!editor.current || busy) return;
    interacting.current = true; editor.current.zoomImage(factor, { transitions: false }); capture(editor.current); interacting.current = false;
  }
  function reset() {
    interacting.current = false;
    opening.current = null;
    editor.current?.reset();
    current.current = null; setCrop(null);
  }
  const title = isArabic ? "ضبط صورة البطاقة" : "Adjust card photo";
  return <section className="photo-framing" aria-label={title}>
    <h4>{title}</h4>
    <p>{isArabic ? "اسحب الصورة أو الإطار، وكبّر بإصبعين. نسبة البطاقة ثابتة. تعرض المعاينة النتيجة المحفوظة." : "Drag the photo; resize the square frame or pinch to zoom. The card ratio stays fixed. Preview shows the saved result."}</p>
    <div dir="ltr">
      <Cropper ref={editor} src={photo.url} className="photo-framing__cropper" canvas={false} crossOrigin={false} checkOrientation={false}
        disabled={busy} transitions={false} imageRestriction={ImageRestriction.none}
        stencilProps={squareStencil} sizeRestrictions={squareLimits}
        positionRestrictions={state => { const { width, height } = state.imageSize; const side = Math.max(width, height); return { left: (width - side) / 2, top: (height - side) / 2, right: (width + side) / 2, bottom: (height + side) / 2 }; }}
        defaultCoordinates={initialCoordinates.current} onChange={capture}
        onMove={instance => { interacting.current = true; capture(instance); }}
        onResize={instance => { interacting.current = true; capture(instance); }} onInteractionStart={() => { interacting.current = true; }} onInteractionEnd={instance => { capture(instance); interacting.current = false; }}
        onReady={() => { setReady(true); setFailed(false); }}
        onError={() => { setFailed(true); setReady(false); }} />
    </div>
    <p>{isArabic ? "معاينة البطاقة" : "Card preview"}</p>
    <div className="photo-framing__preview"><img src={photo.url} alt={photo.altText} style={crop ? catalogueCropStyle(crop) : undefined} /></div>
    {failed ? <p role="alert">{isArabic ? "تعذر تحميل الصورة. أغلق المحرر وحاول مجددًا." : "Could not load the photo. Close the editor and try again."}</p> : null}
    <div className="photo-framing__actions">
      <button className="photo-framing__zoom" type="button" disabled={busy || !ready} onClick={() => zoom(1.1)}>{isArabic ? "تكبير" : "Zoom in"}</button>
      <button className="photo-framing__zoom" type="button" disabled={busy || !ready} onClick={() => zoom(1 / 1.1)}>{isArabic ? "تصغير" : "Zoom out"}</button>
      <button type="button" disabled={busy} onClick={reset}>{isArabic ? "إعادة الصورة كاملة" : "Reset to full photo"}</button>
      <button type="button" disabled={busy || !ready || failed} onClick={() => onSave(current.current, expected.current)}>{isArabic ? (draft ? "تطبيق التأطير" : "حفظ التأطير") : (draft ? "Apply framing" : "Save framing")}</button>
      <button type="button" disabled={busy} onClick={onCancel}>{isArabic ? "إلغاء" : "Cancel"}</button>
    </div>
  </section>;
}
