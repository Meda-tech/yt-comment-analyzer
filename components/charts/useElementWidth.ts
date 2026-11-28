"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Tracks an element's width with ResizeObserver (0 until mounted).
 *
 * Width changes during printing are ignored on purpose: Chrome lays the page
 * out again at paper width, and a chart that re-renders at that moment comes
 * out blank in the PDF. Charts keep their screen size instead and print CSS
 * scales the SVG (it has a viewBox) to fit the page.
 */
export function useElementWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const printing = window.matchMedia("print");
    const ro = new ResizeObserver(([entry]) => {
      if (printing.matches) return;
      setWidth(Math.round(entry.contentRect.width));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return [ref, width] as const;
}
