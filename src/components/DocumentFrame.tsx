import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** The A4 sheet's width in CSS pixels (210 mm). */
const SHEET = 794;

/** A quotation or invoice as the gateway draws it: the same page as its PDF and image, shrunk to fit the space. The website
 *  has no layout of its own for documents. The frame runs no scripts; same-origin only lets its height be read. */
export function DocumentFrame({ html, title, className }: { html: string; title: string; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [width, setWidth] = useState(SHEET);
  const [height, setHeight] = useState(Math.round(SHEET * Math.SQRT2));
  useEffect(() => {
    const element = box.current;
    if (!element || typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const measure = () => {
    const full = frame.current?.contentDocument?.querySelector<HTMLElement>(".page")?.offsetHeight;
    if (full) setHeight(full);
  };
  const scale = Math.min(1, width / SHEET) || 1;
  return (
    <div ref={box} className={cn("w-full overflow-hidden", className)} style={{ height: height * scale }}>
      <iframe ref={frame} title={title} srcDoc={html} sandbox="allow-same-origin" onLoad={measure} scrolling="no"
        className="mx-auto block max-w-none origin-top-left border-0 bg-white" style={{ width: SHEET, height, transform: `scale(${scale})`, marginLeft: Math.max(0, (width - SHEET) / 2) }} />
    </div>
  );
}
