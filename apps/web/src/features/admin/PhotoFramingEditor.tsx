import { useRef, useState, type PointerEvent, type KeyboardEvent } from "react";
import { catalogueCropStyle, readCatalogueCrop, squareCrop, type CatalogueCrop } from "../../../../api/src/lib/photo-framing";
import type { AdminPhoto } from "./admin-api";

type Point = { x: number; y: number };
type Gesture = {
  crop: CatalogueCrop; points: Point[]; side: number; width: number; height: number;
  corner?: { x: number; y: number };
};

/** Gestures are calculated in source pixels, independent of device pixels and editor size. */
export function PhotoFramingEditor({ photo, isArabic, busy, onSave, onCancel, draft = false }: {
  photo: AdminPhoto; isArabic: boolean; busy: boolean; draft?: boolean;
  onSave: (crop: CatalogueCrop | null, expectedCrop: string | null) => void;
  onCancel: () => void;
}) {
  const [crop, setCrop] = useState<CatalogueCrop | null>(() => readCatalogueCrop(photo.catalogueCrop));
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [selection, setSelection] = useState<{ x: number; y: number; size: number } | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const points = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | null>(null);
  const pendingCrop = useRef<CatalogueCrop | null>(null);
  // Keep the opening value: another admin's save must produce a conflict, not be overwritten.
  const expectedCrop = useRef(photo.catalogueCrop ?? null);
  const currentCrop = useRef(crop);
  function update(value: CatalogueCrop | null) { currentCrop.current = value; setCrop(value); }
  const text = isArabic ? {
    title: "ضبط صورة البطاقة", help: "على الهاتف: كبّر بإصبعين وحرّك الصورة بإصبع واحد. على الكمبيوتر: اسحب الصورة أو زوايا الإطار، ثم اتركها للمعاينة. لا تتغير صورة صفحة المنتج.",
    save: draft ? "تطبيق التأطير" : "حفظ التأطير", cancel: "إلغاء", reset: "إعادة الصورة كاملة", plus: "تكبير", minus: "تصغير",
    frame: "تأطير الصورة: الأسهم للتحريك، وزرّا الجمع والطرح للتكبير والتصغير", handle: "تغيير حجم مربع القص", error: "تعذر تحميل الصورة. أغلق المحرر وحاول مجددًا.",
  } : {
    title: "Adjust card photo", help: "Phone: pinch to zoom; drag with one finger. Desktop: drag the photo or frame corners, then release to preview. Product-page photos stay unchanged.",
    save: draft ? "Apply framing" : "Save framing", cancel: "Cancel", reset: "Reset to full photo", plus: "Zoom in", minus: "Zoom out",
    frame: "Photo framing: arrow keys move; plus and minus zoom", handle: "Resize square crop", error: "Could not load the photo. Close the editor and try again.",
  };
  function active() {
    return dimensions ? currentCrop.current ?? squareCrop(dimensions.width, dimensions.height) : null;
  }
  function local(event: PointerEvent<HTMLDivElement>): Point {
    const r = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - r.left, y: event.clientY - r.top };
  }
  function begin(corner?: { x: number; y: number }) {
    const c = active(), r = viewport.current?.getBoundingClientRect();
    if (!c || !r || !dimensions) return;
    // Begin from the largest square when uncropped; only movement or zoom commits a crop.
    gesture.current = { crop: c, points: [...points.current.values()], side: r.width, ...dimensions, corner };
    pendingCrop.current = null;
  }
  function down(event: PointerEvent<HTMLDivElement>) {
    if (busy || !dimensions || event.button > 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    points.current.set(event.pointerId, local(event));
    const handle = (event.target as HTMLElement).closest<HTMLElement>("[data-corner]")?.dataset.corner;
    if (points.current.size <= 2) {
      begin(handle && event.pointerType === "mouse" ? { x: handle.includes("r") ? 1 : -1, y: handle.includes("b") ? 1 : -1 } : undefined);
    } else gesture.current = null;
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    if (!points.current.has(event.pointerId) || busy) return;
    points.current.set(event.pointerId, local(event));
    const g = gesture.current;
    if (!g) return;
    const now = [...points.current.values()];
    const oldSide = g.crop.width * g.width;
    const cx = (g.crop.x + g.crop.width / 2) * g.width;
    const cy = (g.crop.y + g.crop.height / 2) * g.height;
    if (g.corner && now.length === 1) {
      // Project the pointer onto the square's diagonal; the opposite corner stays fixed.
      const factor = Math.max(.1, Math.min(Math.min(g.width, g.height) / oldSide,
        1 + (g.corner.x * (now[0].x - g.points[0].x) + g.corner.y * (now[0].y - g.points[0].y)) / (2 * g.side)));
      const size = Math.max(Math.min(g.width, g.height) / 10, oldSide * factor);
      const ratio = size / oldSide;
      const x = g.corner.x < 0 ? 1 - ratio : 0, y = g.corner.y < 0 ? 1 - ratio : 0;
      setSelection({ x, y, size: ratio });
      pendingCrop.current = squareCrop(g.width, g.height, cx + g.corner.x * (size - oldSide) / 2, cy + g.corner.y * (size - oldSide) / 2, size);
    } else if (now.length === 2 && g.points.length === 2) {
      const distance = (p: Point[]) => Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y);
      const startDistance = distance(g.points), nextDistance = distance(now);
      if (startDistance < 1 || nextDistance < 1) return;
      const short = Math.min(g.width, g.height);
      const size = Math.max(short / 10, Math.min(short, oldSide * startDistance / nextDistance));
      const start = { x: (g.points[0].x + g.points[1].x) / 2, y: (g.points[0].y + g.points[1].y) / 2 };
      const next = { x: (now[0].x + now[1].x) / 2, y: (now[0].y + now[1].y) / 2 };
      // Preserve the source point under the fingers while both distance and midpoint change.
      const anchorX = g.crop.x * g.width + start.x / g.side * oldSide;
      const anchorY = g.crop.y * g.height + start.y / g.side * oldSide;
      update(squareCrop(g.width, g.height, anchorX + (.5 - next.x / g.side) * size, anchorY + (.5 - next.y / g.side) * size, size));
    } else if (now.length === 1 && g.points.length === 1) {
      update(squareCrop(g.width, g.height, cx - (now[0].x - g.points[0].x) * oldSide / g.side,
        cy - (now[0].y - g.points[0].y) * oldSide / g.side, oldSide));
    }
  }
  function end(event: PointerEvent<HTMLDivElement>) {
    if (!points.current.has(event.pointerId)) return;
    if (event.type === "pointerup" && pendingCrop.current) update(pendingCrop.current);
    pendingCrop.current = null; gesture.current = null; setSelection(null);
    points.current.delete(event.pointerId);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (event.type === "pointerup" && points.current.size === 1) begin();
  }
  function zoom(factor: number) {
    const c = active();
    if (!c || !dimensions || busy) return;
    update(squareCrop(dimensions.width, dimensions.height, (c.x + c.width / 2) * dimensions.width,
      (c.y + c.height / 2) * dimensions.height, c.width * dimensions.width / factor));
  }
  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || busy) return;
    if (event.key === "+" || event.key === "=") { event.preventDefault(); zoom(1.1); return; }
    if (event.key === "-") { event.preventDefault(); zoom(1 / 1.1); return; }
    const c = active();
    if (!c || !dimensions || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const delta = c.width * dimensions.width * .02;
    update(squareCrop(dimensions.width, dimensions.height,
      (c.x + c.width / 2) * dimensions.width + (event.key === "ArrowLeft" ? delta : event.key === "ArrowRight" ? -delta : 0),
      (c.y + c.height / 2) * dimensions.height + (event.key === "ArrowUp" ? delta : event.key === "ArrowDown" ? -delta : 0), c.width * dimensions.width));
  }
  return <section className="photo-framing" aria-label={text.title}>
    <h4>{text.title}</h4><p>{text.help}</p>
    <div ref={viewport} className="photo-framing__viewport" dir="ltr" tabIndex={0} role="group" aria-label={text.frame}
      onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      onKeyDown={keyboard} onContextMenu={event => event.preventDefault()}>
      <img src={photo.url} alt={photo.altText} draggable={false} style={crop ? catalogueCropStyle(crop) : undefined}
        onLoad={event => setDimensions({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
        onError={() => { setFailed(true); setDimensions(null); }} />
      <div className="photo-framing__selection" style={selection ? { left: `${selection.x * 100}%`, top: `${selection.y * 100}%`, width: `${selection.size * 100}%`, height: `${selection.size * 100}%` } : undefined}>
        {["tl", "tr", "bl", "br"].map(corner => <span key={corner} data-corner={corner} className={`photo-framing__handle photo-framing__handle--${corner}`} aria-hidden="true" title={text.handle} />)}
      </div>
    </div>
    {failed ? <p role="alert">{text.error}</p> : null}
    <div className="photo-framing__actions">
      <button type="button" disabled={busy || !dimensions} onClick={() => zoom(1.1)}>{text.plus}</button>
      <button type="button" disabled={busy || !dimensions} onClick={() => zoom(1 / 1.1)}>{text.minus}</button>
      <button type="button" disabled={busy} onClick={() => update(null)}>{text.reset}</button>
      <button type="button" disabled={busy || !dimensions || failed} onClick={() => onSave(currentCrop.current, expectedCrop.current)}>{text.save}</button>
      <button type="button" disabled={busy} onClick={onCancel}>{text.cancel}</button>
    </div>
  </section>;
}
