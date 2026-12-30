import { useEffect, useState, type RefObject } from "react";

export type FooterPlacement = { docked: boolean; footerHeight: number };
export function useFooterPlacement(footer: RefObject<HTMLElement | null>, active: boolean): FooterPlacement {
  const [placement, setPlacement] = useState<FooterPlacement>({ docked: false, footerHeight: 0 });
  useEffect(() => {
    if (!active) { setPlacement({ docked: false, footerHeight: 0 }); return; }
    const element = footer.current;
    if (!element) { setPlacement({ docked: false, footerHeight: 0 }); return; }
    const measure = () => setPlacement((current) => ({ ...current, footerHeight: element.offsetHeight }));
    measure();
    const visibility = typeof IntersectionObserver === "undefined" ? null
      : new IntersectionObserver(([entry]) => setPlacement({ docked: entry.isIntersecting, footerHeight: element.offsetHeight }));
    visibility?.observe(element);
    const size = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    size?.observe(element);
    return () => { visibility?.disconnect(); size?.disconnect(); };
  }, [footer, active]);
  return placement;
}
