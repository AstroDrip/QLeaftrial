import { useEffect, useRef, useState, type PointerEvent, type FocusEvent, type KeyboardEvent, type MouseEvent } from "react";
const DETAIL_EVENT = "qleaves-card-details-open";
const HOLD_MS = 450;
const MOVE_PX = 10;

/** Hold only the photograph; normal taps, cart actions and scrolling stay independent. */
export function useCardDetails(enabled: boolean, id: string) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [held, setHeld] = useState(false);
  const pointer = useRef<{ id: number; x: number; y: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const suppressUntil = useRef(0);
  function cancel() {
    clearTimeout(timer.current); pointer.current = null; setHeld(false);
    if (suppressUntil.current) suppressUntil.current = Date.now() + 1000;
  }
  useEffect(() => {
    const closeOther = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== id) { cancel(); setHovered(false); setFocused(false); }
    };
    document.addEventListener(DETAIL_EVENT, closeOther);
    return () => { clearTimeout(timer.current); document.removeEventListener(DETAIL_EVENT, closeOther); };
  }, [id]);
  return {
    open: enabled && (hovered || focused || held),
    handlers: {
      onPointerEnter: (event: PointerEvent<HTMLElement>) => {
        if (enabled && event.pointerType === "mouse" && window.matchMedia?.("(any-hover: hover) and (any-pointer: fine)").matches) setHovered(true);
      },
      onPointerLeave: () => { setHovered(false); cancel(); },
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType === "mouse") return;
        cancel(); setHovered(false); setFocused(false);
        if (!event.isPrimary) return;
        suppressUntil.current = 0;
        if (!enabled || event.button > 0 || (event.target as Element).closest("button")) return;
        const image = event.currentTarget.querySelector(".product-card__media")?.getBoundingClientRect();
        if (!image || event.clientX < image.left || event.clientX > image.right || event.clientY < image.top || event.clientY > image.bottom) return;
        pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
        timer.current = setTimeout(() => {
          document.dispatchEvent(new CustomEvent(DETAIL_EVENT, { detail: id }));
          suppressUntil.current = Infinity; setHeld(true);
        }, HOLD_MS);
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        const start = pointer.current;
        if (start?.id === event.pointerId && Math.hypot(event.clientX - start.x, event.clientY - start.y) > MOVE_PX) cancel();
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onContextMenu: (event: MouseEvent<HTMLElement>) => { if (pointer.current || suppressUntil.current > Date.now()) event.preventDefault(); },
      onClickCapture: (event: MouseEvent<HTMLElement>) => {
        if (!(event.target as Element).closest("button") && suppressUntil.current > Date.now()) {
          event.preventDefault(); event.stopPropagation(); suppressUntil.current = 0;
        }
      },
      onFocus: (event: FocusEvent<HTMLElement>) => {
        if (event.target instanceof Element && event.target.matches("a:focus-visible")) setFocused(true);
      },
      onBlur: (event: FocusEvent<HTMLElement>) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); },
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        suppressUntil.current = 0;
        if (event.key === "Escape") { cancel(); setHovered(false); setFocused(false); }
      },
    },
  };
}
