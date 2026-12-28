import { useEffect } from "react";

const CONTROL = "a, button, input, select, textarea, label, img, svg, [role=button], [role=combobox], [data-footer-divider]";

/** Whether the element drawn at a point under a floating button is something the button must not hide. */
function isContent(element: Element, box: DOMRect, pageToo: boolean) {
  if (!element.closest(pageToo ? "footer, main" : "footer")) return false;
  if (element.closest(CONTROL)) return true;
  return [...element.childNodes].some(node => {
    if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) return false;
    const range = document.createRange();
    range.selectNodeContents(node);
    return [...range.getClientRects()].some(r => r.left < box.right && box.left < r.right && r.top < box.bottom && box.top < r.bottom);
  });
}

function covers(button: Element, pageToo: boolean) {
  const box = button.getBoundingClientRect();
  if (!box.width || !document.elementsFromPoint) return false;
  const steps = (from: number, to: number) => Array.from({ length: 6 }, (_, i) => from + 1 + ((to - from - 2) * i) / 5);
  return steps(box.left, box.right).some(x => steps(box.top, box.bottom).some(y => {
    const under = document.elementsFromPoint(x, y).find(element => !element.closest("[data-floating]"));
    return !!under && isContent(under, box, pageToo);
  }));
}

/** travelian#445, #461, #462, #468: the floating buttons (marked data-floating) are hidden while they would sit on text,
 *  a button, a field or a picture: in the footer at every width, and in the page below 1024px when `page` is true. */
export function useFloatingClearance(page: boolean) {
  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      const pageToo = page && window.matchMedia("(max-width: 1023px)").matches;
      document.querySelectorAll("[data-floating]").forEach(button => {
        // Never hide the button that has the keyboard focus; a hovered one is widened, so it keeps its state.
        if (button.matches(":hover") && !button.hasAttribute("data-covering")) return;
        button.toggleAttribute("data-covering", !button.contains(document.activeElement) && covers(button, pageToo));
      });
    };
    const schedule = () => { frame ||= requestAnimationFrame(check); };
    const events = ["scroll", "resize", "click", "focusin", "focusout", "load", "transitionend"] as const;
    events.forEach(name => window.addEventListener(name, schedule, { capture: true, passive: true }));
    const changes = new MutationObserver(schedule);
    changes.observe(document.body, { childList: true, subtree: true });
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      events.forEach(name => window.removeEventListener(name, schedule, { capture: true }));
      changes.disconnect();
    };
  }, [page]);
}
