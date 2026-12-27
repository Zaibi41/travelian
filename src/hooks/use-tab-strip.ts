import { useCallback, useEffect, useState } from "react";

/**
 * A row of tabs that may not fit (issue 467). Put the returned ref and the class "tab-strip" (src/styles/theme.css)
 * on the element that scrolls: the open tab is scrolled fully into view (only the strip moves, never the page), and
 * `data-fade` says which edges have more tabs, so they fade instead of showing a scrollbar.
 */
export function useTabStrip(activeKey: unknown) {
  const [strip, setStrip] = useState<HTMLElement | null>(null);
  const fade = useCallback((element: HTMLElement) => {
    const start = element.scrollLeft > 1;
    const end = element.scrollLeft + element.clientWidth < element.scrollWidth - 1;
    element.dataset.fade = start && end ? "both" : start ? "start" : end ? "end" : "none";
  }, []);

  useEffect(() => {
    if (!strip) return;
    const reveal = () => {
      const active = strip.querySelector<HTMLElement>('[aria-current="page"], [aria-selected="true"]');
      if (active) {
        const box = strip.getBoundingClientRect();
        const tab = active.getBoundingClientRect();
        // Outside the strip (or under its fade): centre it.
        const left = tab.left - box.left + strip.scrollLeft;
        if (left < strip.scrollLeft + 32 || left + tab.width > strip.scrollLeft + strip.clientWidth - 32) {
          strip.scrollLeft = Math.max(0, left - (strip.clientWidth - tab.width) / 2);
        }
      }
      fade(strip);
    };
    const onScroll = () => fade(strip);
    reveal();
    strip.addEventListener("scroll", onScroll, { passive: true });
    // The width changes with the screen, and with counts or fonts that load later.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(reveal);
    observer?.observe(strip);
    if (strip.firstElementChild) observer?.observe(strip.firstElementChild);
    return () => {
      strip.removeEventListener("scroll", onScroll);
      observer?.disconnect();
    };
  }, [strip, activeKey, fade]);

  return setStrip;
}
