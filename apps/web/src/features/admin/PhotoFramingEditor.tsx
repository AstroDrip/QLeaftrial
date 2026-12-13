import { lazy, Suspense } from "react";
const Editor = lazy(() => import("./AdvancedPhotoFramingEditor"));
export function PhotoFramingEditor(props: import("./AdvancedPhotoFramingEditor").PhotoFramingProps) {
  return <Suspense fallback={<p role="status">{props.isArabic ? "جارٍ تحميل المحرر…" : "Loading photo editor…"}</p>}><Editor {...props} /></Suspense>;
}
