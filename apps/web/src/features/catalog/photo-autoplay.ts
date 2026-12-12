import { useEffect, useRef, type RefObject } from "react";

// One timer for every slideshow on the page. Each slideshow registers only while it is on screen (and the visitor
// has not asked for reduced motion); the timer runs only while something is registered and the tab is visible.
// Slideshows are given different starting delays so a row of cards never changes all at once.
type Subscriber = { due: number; period: number; advance: () => void; prepare?: () => void; prepared: boolean };

const subscribers = new Set<Subscriber>();
const TICK_MS = 200;
type VisibilityPool = { observer: IntersectionObserver; targets: Map<Element, (entry: IntersectionObserverEntry) => void> };
const visibilityPools = new Map<number, VisibilityPool>();
function observeVisibility(target: Element, threshold: number, callback: (entry: IntersectionObserverEntry) => void): () => void {
  let pool = visibilityPools.get(threshold);
  if (!pool) {
    const targets = new Map<Element, (entry: IntersectionObserverEntry) => void>();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) targets.get(entry.target)?.(entry);
    }, { threshold: [0, threshold] });
    pool = { observer, targets };
    visibilityPools.set(threshold, pool);
  }
  const shared = pool;
  shared.targets.set(target, callback);
  shared.observer.observe(target);
  return () => {
    shared.targets.delete(target);
    shared.observer.unobserve(target);
    if (!shared.targets.size) { shared.observer.disconnect(); visibilityPools.delete(threshold); }
  };
}
let timer: ReturnType<typeof setInterval> | null = null;

function run() {
  if (typeof document !== "undefined" && document.hidden) return;
  const now = performance.now();
  for (const subscriber of subscribers) {
    if (now < subscriber.due) {
      if (!subscriber.prepared && subscriber.prepare && subscriber.due - now <= 800) {
        subscriber.prepared = true;
        subscriber.prepare();
      }
      continue;
    }
    subscriber.prepared = false;
    subscriber.due = now + subscriber.period;
    subscriber.advance();
  }
}

function sync() {
  const shouldRun = subscribers.size > 0 && (typeof document === "undefined" || !document.hidden);
  if (shouldRun && !timer) timer = setInterval(run, TICK_MS);
  if (!shouldRun && timer) { clearInterval(timer); timer = null; }
}

if (typeof document !== "undefined") {
  // Back from another tab: start counting again rather than changing every slideshow at the same moment.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      const now = performance.now();
      for (const subscriber of subscribers) { subscriber.prepared = false; subscriber.due = now + subscriber.period * (0.5 + Math.random() * 0.5); }
    }
    sync();
  });
}

/** For tests: how many slideshows are currently registered with the shared timer. */
export function activeSlideshowCount(): number {
  return subscribers.size;
}

/**
 * Calls `advance` every `periodMs` while `enabled`, the element is at least `threshold` visible and the tab is
 * visible. The first change comes after a staggered delay.
 */
export function useAutoAdvance(
  element: RefObject<Element | null>,
  { enabled, periodMs, threshold = 0.6, advance, prepare }: { enabled: boolean; periodMs: number; threshold?: number; advance: () => void; prepare?: () => void },
) {
  const latest = useRef(advance);
  latest.current = advance;
  const latestPrepare = useRef(prepare);
  latestPrepare.current = prepare;

  useEffect(() => {
    const target = element.current;
    if (!enabled || !target) return;
    const subscriber: Subscriber = { due: 0, period: periodMs, advance: () => latest.current(), prepare: () => latestPrepare.current?.(), prepared: false };
    const join = () => {
      if (subscribers.has(subscriber)) return;
      subscriber.prepared = false;
      subscriber.due = performance.now() + periodMs * (0.6 + Math.random() * 0.6);
      subscribers.add(subscriber);
      sync();
    };
    const leave = () => { subscribers.delete(subscriber); sync(); };
    if (typeof IntersectionObserver === "undefined") {
      join();
      return leave;
    }
    const unobserve = observeVisibility(target, threshold, entry => {
      if (entry.isIntersecting && entry.intersectionRatio >= threshold) join();
      else leave();
    });
    return () => { unobserve(); leave(); };
  }, [element, enabled, periodMs, threshold]);
}
