"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { HeroSidecar } from "@/lib/data/useAmaya";
import type { AmayaIndex, UnitInfo } from "@/lib/data/register";
import { coverCrop } from "@/lib/hero/idMask";
import { levelZ, projector, toSite } from "@/lib/hero/project";
import { easeInOut } from "@/lib/hero/orbit";

/*
 * N3: from the top view to the plan (docs/amaya-next-phase/07_SELECTION_TO_INTERIOR.md). Runs once the camera has risen to the
 * top view (an ordinary clip move). In screen space, over the top-view still:
 *   1. push (1.1 s): the top still is enlarged about the chosen tower to exactly the framing of that tower's close top still
 *      (same orientation and height, lens 135 vs 35 mm: the scale is the lens ratio, the anchor is the projected tower);
 *      the close still dissolves in over the second half, so the soft enlarged pixels never stay on screen;
 *   2. plate (0.6 s): the floor is cut into the roof: the register outlines of every home on that level, projected with the
 *      close camera's own numbers, are drawn in, the chosen home in brass;
 *   3. hand-over: reports where the chosen home is on screen (centre, pixels per metre, rotation), and the plan sheet grows
 *      out of exactly that outline (PlanSheet).
 * A key or tap speeds the rest up to about 0.3 s. Nothing is ever shown before its image has decoded.
 */

export interface PlanHandover { cx: number; cy: number; pxPerM: number; rotDeg: number }
export interface Rect { left: number; top: number; width: number; height: number }

/* WP-T3 (G-2): push and plate compressed (were 1100 and 600 ms) so rise + plan stays within 3.5 s. The grammar is unchanged. */
const PUSH = 700, PLATE = 400;

async function decoded(src: string): Promise<HTMLImageElement | null> {
  const im = new Image();
  im.decoding = "async";
  im.src = src;
  try { await im.decode(); return im; } catch { return null; }
}

export default function PlanRise({ idx, u, level, top, topSrc, topRect, close, closeSrc, insetRight, onPlate }: {
  idx: AmayaIndex; u: UnitInfo; level: number; top: HeroSidecar; topSrc: string; topRect: Rect;
  close: HeroSidecar | null; closeSrc: string | null; insetRight: number; onPlate: (h: PlanHandover) => void;
}) {
  const [vw, vh] = [typeof window === "undefined" ? 1 : window.innerWidth, typeof window === "undefined" ? 1 : window.innerHeight];
  const [ready, setReady] = useState<{ close: boolean } | null>(null);
  const topImg = useRef<HTMLImageElement>(null), closeImg = useRef<HTMLImageElement>(null), plate = useRef<SVGSVGElement>(null);
  const cb = useRef(onPlate);
  cb.current = onPlate;

  // Geometry: where the close still sits (cover crop, focused on the chosen floor), and the top still's end rectangle.
  const geo = useMemo(() => {
    const z = levelZ(level);
    const floorPolys = (idx.floor(u.tower, level)?.unitIds ?? []).map((id) => {
      const h = idx.unitById.get(id);
      const fp = h?.raw.footprints.find((f) => f.level === level);
      return fp ? { id, poly: toSite(u.tower, fp.polygon) } : null;
    }).filter((x): x is { id: string; poly: [number, number][] } => !!x);
    const home = floorPolys.find((p) => p.id === u.id)?.poly ?? toSite(u.tower, u.raw.footprints[0]?.polygon ?? [[0, 0]]);
    const centre = home.reduce((a, [x, y]) => [a[0] + x / home.length, a[1] + y / home.length], [0, 0]);
    const plateC = floorPolys.flat().length ? floorPolys.flatMap((p) => p.poly).reduce((a, [x, y], _i, arr) => [a[0] + x / arr.length, a[1] + y / arr.length], [0, 0]) : centre;
    const cam = close ?? top, P = projector(cam);
    const [CW, CH] = cam.size;
    const [fx, fy] = P.project(plateC[0]!, plateC[1]!, z);
    const sc0 = Math.max(vw / CW, vh / CH);
    const crop = coverCrop(CW, CH, vw, vh, fx + insetRight / 2 / sc0, fy);
    const toScreen = (x: number, y: number) => { const [a, b] = P.project(x, y, z); return [(a - crop.x) * crop.s, (b - crop.y) * crop.s] as [number, number]; };
    // the top still's end rectangle: the tower anchor lands where the close still shows it, at the lens ratio
    const PT = projector(top), [TW] = top.size;
    const [tx, ty] = PT.project(plateC[0]!, plateC[1]!, z);
    const [sx, sy] = toScreen(plateC[0]!, plateC[1]!);
    const k = close ? P.focal / PT.focal : 1;
    const s = crop.s * k * (close ? 1 : TW / CW);
    const topEnd = close ? { left: sx - tx * s, top: sy - ty * s, width: top.size[0] * s, height: top.size[1] * s } : null;
    const cropRect = { left: -crop.x * crop.s, top: -crop.y * crop.s, width: CW * crop.s, height: CH * crop.s };
    const a = toScreen(0, 0), b = toScreen(0, 10);
    const rot = (Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180) / Math.PI;
    const hc = toScreen(centre[0]!, centre[1]!);
    return {
      cropRect, topEnd, anchor: { tx, ty, sx, sy }, homes: floorPolys.map((p) => ({ id: p.id, pts: p.poly.map(([x, y]) => toScreen(x, y)) })),
      hand: { cx: hc[0], cy: hc[1], pxPerM: P.scaleAt(z) * crop.s, rotDeg: rot } as PlanHandover,
    };
  }, [idx, u, level, top, close, vw, vh, insetRight]);

  // Both images decoded before anything is shown (the top copy is the same file the still shows, so it appears unchanged).
  useEffect(() => {
    let live = true;
    Promise.all([decoded(topSrc), closeSrc ? decoded(closeSrc) : Promise.resolve(null)]).then(([t, c]) => {
      if (!live) return;
      if (!t) { cb.current(geo.hand); return; }
      setReady({ close: !!c });
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    if (!ready) return;
    let raf = 0, last = performance.now(), t = 0, rate = 1, handed = false;
    const hurry = () => { rate = Math.max(rate, ((PUSH + PLATE) - t) / 300); };
    window.addEventListener("pointerdown", hurry, true);
    window.addEventListener("keydown", hurry, true);
    const ti = topImg.current, ci = closeImg.current, pl = plate.current;
    const end = geo.topEnd;               // pushes even when the close still is not there (softer, but the same framing)
    const tick = (now: number) => {
      t += (now - last) * rate; last = now;
      const p = easeInOut(Math.min(1, t / PUSH));
      if (ti && end) {
        // the scale grows geometrically (a steady push, as a lens would) while the tower travels in a straight line to its end point
        const { tx, ty, sx, sy } = geo.anchor, W = top.size[0];
        const s0 = topRect.width / W, s1 = end.width / W, sc = s0 * Math.pow(s1 / s0, p);
        const ax = topRect.left + tx * s0 + (sx - (topRect.left + tx * s0)) * p, ay = topRect.top + ty * s0 + (sy - (topRect.top + ty * s0)) * p;
        const left = ax - tx * sc, topY = ay - ty * sc;
        ti.style.transform = `translate(${left - topRect.left}px, ${topY - topRect.top}px) scale(${sc / s0})`;
      }
      if (ci) ci.style.opacity = String(Math.min(1, Math.max(0, (t - PUSH * 0.5) / (PUSH * 0.5))));
      if (pl) {
        const q = Math.min(1, Math.max(0, (t - PUSH) / PLATE));
        pl.style.opacity = String(q > 0 ? 1 : 0);
        pl.style.setProperty("--draw", String(easeInOut(q)));
      }
      if (t >= PUSH + PLATE && !handed) { handed = true; cb.current(geo.hand); }
      if (t < PUSH + PLATE + 50) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("pointerdown", hurry, true); window.removeEventListener("keydown", hurry, true); };
  }, [ready, geo, topRect]);

  const pts = (p: [number, number][]) => p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  return (
    <div className="planrise" aria-hidden="true" data-ready={ready ? "1" : "0"}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img ref={topImg} className="pr-img" src={topSrc} alt="" draggable={false} style={{ left: topRect.left, top: topRect.top, width: topRect.width, height: topRect.height }} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {closeSrc && ready?.close && <img ref={closeImg} className="pr-img" src={closeSrc} alt="" draggable={false} style={{ ...geo.cropRect, opacity: 0 }} />}
      <svg ref={plate} className="pr-plate" width={vw} height={vh} viewBox={`0 0 ${vw} ${vh}`} style={{ opacity: 0 }}>
        {geo.homes.map((h) => (
          <polygon key={h.id} points={pts(h.pts)} pathLength={1} className={`pr-home${h.id === u.id ? " is-on" : ""}`} />
        ))}
      </svg>
    </div>
  );
}
