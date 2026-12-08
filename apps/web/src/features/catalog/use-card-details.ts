import { useEffect, useRef, useState, type PointerEvent, type MouseEvent } from "react";

export const CARD_HOLD_MS = 450;
export const CARD_MOVE_PX = 10;

/** One pointer gesture: scrolling cancels it; only a completed hold consumes a click. */
export function useCardDetails(enabled: boolean) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [held, setHeld] = useState(false);
  const pointer = useRef<{ id: number; x: number; y: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const suppressUntil = useRef(0);
  function cancel() { clearTimeout(timer.current); pointer.current = null; setHeld(false); }
  useEffect(() => () => clearTimeout(timer.current), []);
  const isAction = (target: EventTarget) => target instanceof Element && Boolean(target.closest("button"));
  return {
    open: enabled && (hovered || focused || held),
    handlers: {
      onPointerEnter: (event: PointerEvent<HTMLElement>) => { if (event.pointerType === "mouse") setHovered(true); },
      onPointerLeave: () => { setHovered(false); cancel(); },
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        suppressUntil.current = 0;
        if (!enabled || event.pointerType === "mouse" || event.isPrimary === false || event.button > 0 || isAction(event.target)) return;
        cancel(); setFocused(false);
        pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
        timer.current = setTimeout(() => { setHeld(true); suppressUntil.current = Number.POSITIVE_INFINITY; }, CARD_HOLD_MS);
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        const start = pointer.current;
        if (start && start.id === event.pointerId && Math.hypot(event.clientX - start.x, event.clientY - start.y) > CARD_MOVE_PX) {
          if (suppressUntil.current) suppressUntil.current = Date.now() + 1000;
          cancel();
        }
      },
      onPointerUp: () => { if (suppressUntil.current) suppressUntil.current = Date.now() + 1000; cancel(); },
      onPointerCancel: () => { if (suppressUntil.current) suppressUntil.current = Date.now() + 1000; cancel(); },
      onContextMenu: (event: MouseEvent<HTMLElement>) => { if (pointer.current || suppressUntil.current > Date.now()) event.preventDefault(); },
      onClickCapture: (event: MouseEvent<HTMLElement>) => {
        if (!isAction(event.target) && suppressUntil.current > Date.now()) { event.preventDefault(); event.stopPropagation(); suppressUntil.current = 0; }
      },
      onFocus: (event: import("react").FocusEvent<HTMLElement>) => { if (!isAction(event.target) && event.target.matches(":focus-visible")) setFocused(true); },
      onBlur: (event: import("react").FocusEvent<HTMLElement>) => { if (!event.currentTarget.contains(event.relatedTarget) || (event.relatedTarget && isAction(event.relatedTarget))) setFocused(false); },
      onKeyDown: (event: import("react").KeyboardEvent<HTMLElement>) => {
        suppressUntil.current = 0;
        if (event.key === "Escape") { setFocused(false); setHovered(false); cancel(); }
      },
    },
  };
}
