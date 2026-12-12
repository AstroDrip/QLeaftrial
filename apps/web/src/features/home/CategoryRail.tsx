import { LocalizedLink as Link } from "../../app/localized-links";
import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "../../lib/use-reduced-motion";
import { useAutoAdvance } from "../catalog/photo-autoplay";

export type RailItem = { key: string; to: string; image: string; srcSet?: string; name: string; count?: string };

/** One native swipeable row; automatic motion stops for the visit as soon as the visitor interacts. */
export function CategoryRail({ items, headingId, title, viewAll, onIntent }: {
  items: RailItem[]; headingId: string; title: string; viewAll: string; onIntent?: () => void;
}) {
const rail = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const [interacted, setInteracted] = useState(false);
  const interactedRef = useRef(false);
  const animation = useRef<number | null>(null);

  const settle = (frame: HTMLDivElement) => {
    const cards = frame.querySelectorAll("li");
    if (cards.length < 2) return;
    const step = Math.abs(
      cards[1].getBoundingClientRect().left -
      cards[0].getBoundingClientRect().left
    );
    if (step < 1) return;

    const direction =
      getComputedStyle(frame).direction === "rtl" ? -1 : 1;
    const max = Math.max(0, frame.scrollWidth - frame.clientWidth);
    const position = Math.min(max, Math.abs(frame.scrollLeft));
    const edge = Math.min(max, Math.round(position / step) * step);

    frame.scrollTo({
      left: direction * edge,
      behavior: "instant"
    });
  };

  const cancelGlide = (frame: HTMLDivElement) => {
    if (animation.current === null) return;
    cancelAnimationFrame(animation.current);
    animation.current = null;
    settle(frame);
    delete frame.dataset.gliding;
  };

  const stop = () => {
    if (interactedRef.current) return;
    interactedRef.current = true;
    setInteracted(true);
    if (rail.current) cancelGlide(rail.current);
  };

  useEffect(() => {
    const frame = rail.current;
    const onVisibility = () => {
      if (document.hidden && frame) cancelGlide(frame);
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      if (frame) cancelGlide(frame);
    };
  }, [reduced]);

  useAutoAdvance(rail, {
    enabled: items.length > 3 && !reduced && !interacted,
    periodMs: 4000,
    threshold: 0.6,
    advance: () => {
      const frame = rail.current;
      if (
        !frame ||
        interactedRef.current ||
        frame.matches(":focus-within") ||
        animation.current !== null ||
        document.hidden
      ) return;

      const cards = frame.querySelectorAll("li");
      if (cards.length < 2) return;

      const max = Math.max(0, frame.scrollWidth - frame.clientWidth);
      if (max <= 2) return;

      const step = Math.abs(
        cards[1].getBoundingClientRect().left -
        cards[0].getBoundingClientRect().left
      );
      if (step < 1) return;

      const direction =
        getComputedStyle(frame).direction === "rtl" ? -1 : 1;

      const from = Math.min(max, Math.abs(frame.scrollLeft));
      const target = from >= max - 3
        ? 0
        : Math.min(max, (Math.round(from / step) + 1) * step);

      frame.dataset.gliding = "";
      let started: number | null = null;

      const glide = (now: number) => {
        if (interactedRef.current || document.hidden) {
          cancelGlide(frame);
          return;
        }

        if (started === null) started = now;
        const t = Math.min(1, (now - started) / 760);
        const eased = t * t * (3 - 2 * t);

        frame.scrollTo({
          left: direction * (from + (target - from) * eased),
          behavior: "instant"
        });

        if (t < 1) {
          animation.current = requestAnimationFrame(glide);
        } else {
          animation.current = null;
          frame.scrollTo({
            left: direction * target,
            behavior: "instant"
          });
          delete frame.dataset.gliding;
        }
      };

      animation.current = requestAnimationFrame(glide);
    }
  });
  return (
    <>
      <div className="section-head">
        <h2 id={headingId}>{title}</h2>
        <div className="section-head__aside"><Link to="/shop">{viewAll}</Link></div>
      </div>
      <div ref={rail} className="rail__scroller" role="group" aria-labelledby={headingId} tabIndex={0} onFocusCapture={stop} onPointerDown={stop} onTouchStart={stop} onWheel={stop} onMouseEnter={stop}>
        <ul className="home-categories">
          {items.map(item => (
            <li key={item.key}>
              <Link to={item.to} onMouseEnter={onIntent} onFocus={onIntent}>
                <img src={item.image} srcSet={item.srcSet} sizes={item.srcSet ? "(max-width: 1023px) 50vw, 33vw" : undefined} alt="" width={640} height={640} loading="lazy" decoding="async" draggable={false} />
                <span className="home-categories__name">{item.name}</span>
                {item.count ? <span className="home-categories__count">{item.count}</span> : null}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
