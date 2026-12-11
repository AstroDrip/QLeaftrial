import { useEffect, useState, type PointerEvent, type FocusEvent, type KeyboardEvent } from "react";

const DETAIL_EVENT = "qleaves-card-details-open";

/** Mouse/keyboard preview and an explicit, persistent touch disclosure. No long-press or click interception. */
export function useCardDetails(enabled: boolean, id: string) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const open = enabled && !dismissed && (hovered || focused || expanded);
  useEffect(() => {
    if (!expanded) return;
    const closeOther = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== id) { setExpanded(false); setDismissed(true); }
    };
    document.addEventListener(DETAIL_EVENT, closeOther);
    return () => document.removeEventListener(DETAIL_EVENT, closeOther);
  }, [expanded, id]);
  function close() { setExpanded(false); setDismissed(true); }
  return {
    open,
    toggle: () => {
      if (open) close();
      else { document.dispatchEvent(new CustomEvent(DETAIL_EVENT, { detail: id })); setExpanded(true); setDismissed(false); }
    },
    handlers: {
      onPointerEnter: (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType === "mouse") { setHovered(true); setDismissed(false); }
      },
      onPointerLeave: () => { setHovered(false); },
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType !== "mouse") { setHovered(false); setFocused(false); }
      },
      onFocus: (event: FocusEvent<HTMLElement>) => {
        if (event.target instanceof Element && event.target.matches("a:focus-visible")) { setFocused(true); setDismissed(false); }
      },
      onBlur: (event: FocusEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      },
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (event.key === "Escape" && open) { close(); }
      },
    },
  };
}
