"use client";

import { useLayoutEffect, useRef, useState } from "react";

/**
 * The pointer label (fix phase, BUG-03 / BUG-09). Glass like the navigation, and kept inside the viewport: it sits down-right of
 * the pointer and flips to the other side of the pointer when it would cross the right or bottom edge, then is clamped to a margin
 * so it can never be clipped. Measured after layout, so no estimate of the text width is needed.
 */
const GAP = 14, MARGIN = 10;

export interface Rect { left: number; top: number; right: number; bottom: number }
const hits = (l: number, t: number, w: number, h: number, a: Rect) => l < a.right && l + w > a.left && t < a.bottom && t + h > a.top;

/**
 * Where the label goes: down-right of the pointer, flipped across it at the right / bottom edge, then clamped inside the margin.
 * `avoid` are controls it must not cover (the view dock): if the first choice would land on one, the other side of the pointer is tried.
 */
export function placeTip(x: number, y: number, w: number, h: number, vw: number, vh: number, avoid: readonly Rect[] = []): { left: number; top: number } {
  const clamp = (l: number, t: number) => ({ left: Math.min(Math.max(MARGIN, l), Math.max(MARGIN, vw - w - MARGIN)), top: Math.min(Math.max(MARGIN, t), Math.max(MARGIN, vh - h - MARGIN)) });
  let left = x + GAP, top = y + GAP;
  if (left + w > vw - MARGIN) left = x - GAP - w;
  if (top + h > vh - MARGIN) top = y - GAP - h;
  let p = clamp(left, top);
  if (avoid.some((a) => hits(p.left, p.top, w, h, a))) {
    const alt = clamp(x - GAP - w, top);
    if (!avoid.some((a) => hits(alt.left, alt.top, w, h, a))) p = alt;
  }
  return p;
}

export function HoverTip({ x, y, children }: { x: number; y: number; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const avoid = [...document.querySelectorAll<HTMLElement>(".dock, .panel")].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
    setPos(placeTip(x, y, el.offsetWidth, el.offsetHeight, window.innerWidth, window.innerHeight, avoid));
  }, [x, y, children]);
  return <div ref={ref} className="tooltip glass" style={{ left: pos?.left ?? x, top: pos?.top ?? y, visibility: pos ? "visible" : "hidden" }} aria-hidden="true">{children}</div>;
}
