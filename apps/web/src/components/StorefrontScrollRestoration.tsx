import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

type Position = { x: number; y: number };
const STORAGE_KEY = "qleaves-scroll-positions-v1";
function readPositions(): Record<string, Position> {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "{}");
    return Object.fromEntries(Object.entries(saved).filter((entry): entry is [string, Position] => {
      const value = entry[1] as Position | null;
      return Boolean(value && Number.isFinite(value.x) && Number.isFinite(value.y) && value.x >= 0 && value.y >= 0);
    }));
  } catch { return {}; }
}

/**
 * History-entry restoration for React Query/Suspense pages. React Router's stock
 * ScrollRestoration restores once when router loaders finish; these routes fetch
 * after that point, so a saved position can be clamped to a short loading screen.
 * Keep the router's location.key/POP semantics, but wait for usable page height.
 * Stop as soon as restored or the visitor takes control; never follow refreshes.
 */
export function StorefrontScrollRestoration() {
  const location = useLocation();
  const navigation = useNavigationType();
  const positions = useRef<Record<string, Position>>(readPositions());
  const current = useRef<{ key: string; position: Position } | null>(null);
  const restoring = useRef(false);

  useEffect(() => {
    const previous = history.scrollRestoration;
    history.scrollRestoration = "manual";
    const remember = () => {
      if (current.current && !restoring.current) {
        current.current.position = { x: window.scrollX, y: window.scrollY };
        positions.current[current.current.key] = current.current.position;
      }
    };
    const persist = () => {
      remember();
      try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(Object.entries(positions.current).slice(-100)))); } catch { /* Browsing still works without storage. */ }
    };
    window.addEventListener("scroll", remember, { passive: true });
    document.addEventListener("click", remember, true);
    window.addEventListener("pagehide", persist);
    return () => {
      persist(); history.scrollRestoration = previous;
      window.removeEventListener("scroll", remember);
      document.removeEventListener("click", remember, true);
      window.removeEventListener("pagehide", persist);
    };
  }, []);

  useLayoutEffect(() => {
    if (current.current?.key === location.key) return;
    if (current.current) positions.current[current.current.key] = current.current.position;
    const saved = navigation === "POP" ? positions.current[location.key] : undefined;
    current.current = { key: location.key, position: saved ?? { x: window.scrollX, y: window.scrollY } };
    if (!saved && location.state?.qleavesPreserveScroll) return;
    let observer: ResizeObserver | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let frame = 0;
    let finished = false;
    function stop() {
      finished = true; restoring.current = false; observer?.disconnect(); clearTimeout(timer); cancelAnimationFrame(frame);
      window.removeEventListener("wheel", stop); window.removeEventListener("touchstart", stop);
      window.removeEventListener("pointerdown", stop); window.removeEventListener("keydown", stop);
    }
    function apply() {
      if (finished) return;
      const target = saved ?? { x: 0, y: 0 };
      if (saved && document.documentElement.scrollHeight - window.innerHeight + 1 < saved.y) return;
      stop();
      const root = document.documentElement;
      const behavior = root.style.scrollBehavior;
      root.style.scrollBehavior = "auto";
      let anchor: HTMLElement | null = null;
      try { anchor = location.hash ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null; } catch { /* Invalid hashes do not break navigation. */ }
      if (!saved && anchor) anchor.scrollIntoView(); else window.scrollTo({ left: target.x, top: target.y, behavior: "instant" });
      root.style.scrollBehavior = behavior;
      if (current.current) current.current.position = { x: window.scrollX, y: window.scrollY };
    }
    restoring.current = true;
    if (typeof ResizeObserver !== "undefined") { observer = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(apply); }); observer.observe(document.body); }
    timer = setTimeout(stop, 15000);
    window.addEventListener("wheel", stop, { passive: true }); window.addEventListener("touchstart", stop, { passive: true });
    window.addEventListener("pointerdown", stop, { passive: true }); window.addEventListener("keydown", stop);
    apply();
    return stop;
  }, [location.key, location.hash, location.state, navigation]);
  return null;
}
