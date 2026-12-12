/**
 * Motion on the home page: on only when the browser allows it, and only while
 * the element is on screen and the tab is visible. Without a window (unit
 * tests) or with "reduce motion", everything is shown in its final state.
 */

import { useEffect, useState, type RefObject } from "react";

const REDUCE = "(prefers-reduced-motion: reduce)";

export function motionAllowed(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return !window.matchMedia(REDUCE).matches;
}

export function useMotionAllowed(): boolean {
  const [allowed, setAllowed] = useState(motionAllowed);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(REDUCE);
    const update = () => setAllowed(!query.matches);
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);
  return allowed;
}

/** True while the element is (partly) on screen and the tab is visible. */
export function useOnScreen(ref: RefObject<Element | null>, enabled: boolean): boolean {
  const [inView, setInView] = useState(false);
  const [pageVisible, setPageVisible] = useState(() => typeof document === "undefined" || !document.hidden);
  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.15 });
    observer.observe(el);
    const onVisibility = () => setPageVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [ref, enabled]);
  return enabled && inView && pageVisible;
}

/**
 * Reveal-on-scroll: marks the root with `data-reveal` (CSS hides `.reveal`
 * children only then) and adds `is-visible` to each `.reveal` as it scrolls
 * into view, once. Without motion nothing is ever hidden.
 */
export function useReveal(ref: RefObject<HTMLElement | null>, enabled: boolean): void {
  useEffect(() => {
    const root = ref.current;
    if (!enabled || !root || typeof IntersectionObserver === "undefined") return;
    const items = [...root.querySelectorAll<HTMLElement>(".reveal")];
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.12 },
    );
    root.setAttribute("data-reveal", "on");
    for (const item of items) observer.observe(item);
    return () => {
      observer.disconnect();
      root.removeAttribute("data-reveal");
      for (const item of items) item.classList.remove("is-visible");
    };
  }, [ref, enabled]);
}
