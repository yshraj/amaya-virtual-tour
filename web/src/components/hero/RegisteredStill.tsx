"use client";

import { traceOutlines, type Pt } from "@/lib/hero/outline";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { focusCrop, lerpCrop, slotBox, zoomCrop, type Box, type Crop, type Focus, type IdMask } from "@/lib/hero/idMask";
import { p7Flags } from "@/lib/flags";
import { buildLut, HL_TOKENS, revealProgress, type HlMode } from "@/lib/highlight/tokens";
import { createHighlighter, type Highlighter, type HlParams } from "@/lib/highlight/gl";
import { hlMaskFor } from "@/lib/highlight/mask";
import { levelAt, type DatumGeom } from "@/lib/hero/datum";
import { easeInOut } from "@/lib/hero/orbit";
import type { HeroSidecar } from "@/lib/data/useAmaya";

/*
 * A pre-rendered photoreal still + a highlight overlay driven by the exact Blender ID pass.
 *  - The image is laid out with a focus-aware cover crop (the development stays in view on any screen shape).
 *  - Hover (mouse) and tap/click read the ID mask under the pointer: what you click is exactly what was rendered.
 *  - On narrow screens the still can be dragged sideways (touch) to see the rest of the view.
 *  - Lens push (`focus`): choosing a tower or floor eases the crop in towards it (a longer lens on the same fixed camera, so the picture
 *    is optically the same); the crop is animated directly on the DOM, and picking, highlight and the clips' start rectangle all read
 *    the crop that is on screen at that moment.
 * Styling of each home / tower comes from the parent via styleOf(slot) and outlineOf(slot); no data logic lives here.
 */

export type SlotStyle = "none" | "hoverTower" | "dim" | "floor" | "floorExcluded" | "hover" | "selected" | "softDim";
const RGBA: Record<SlotStyle, [number, number, number, number]> = {
  none: [0, 0, 0, 0],
  dim: [12, 14, 18, 92],
  hoverTower: [255, 244, 225, 46],
  floor: [214, 178, 112, 74],
  floorExcluded: [96, 98, 104, 150],
  hover: [214, 178, 112, 128],
  selected: [222, 182, 110, 176],
  softDim: [12, 14, 18, 40],
};
const OUTLINE: Record<number, [number, number, number, number]> = { 1: [255, 250, 240, 235], 2: [226, 190, 122, 245], 5: [255, 250, 240, 210] };   // 5 = the chosen tower's whole silhouette

export interface StillTarget { slot: number; home?: string; tower?: string }

/** The level datum beside the chosen tower (see lib/hero/datum.ts), drawn on the overlay so it moves with the lens push. */
export interface DatumSpec {
  geom: DatumGeom;
  tower: string;
  current: number | null;
  /** Levels marked with a small brass dot (duplex, Sky Villa). */
  marks: Map<number, "duplex" | "villa">;
  homesOn: (level: number) => number;
  /** Commit a floor (tap, release after a drag, arrow keys). */
  onPick: (level: number) => void;
  /** A floor under the pointer while hovering or dragging (null when it leaves): the parent highlights it on the tower. */
  onPreview: (level: number | null) => void;
  /** Numbers beside every fifth floor (desktop). */
  numbers: boolean;
}
/** Leader line from the chosen home to its card (desktop). */
export interface LeaderSpec { box: Box; to: () => DOMRect | null }
/** Sprint 1 (D): a tower's name above it (and, while the finder filters, how many of its homes match). Drawn on the overlay canvas, so it follows the crop. */
export interface TowerLabel { id: string; box: Box; text: string; sub: string | null; active: boolean }

const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';
const SANS = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const STONE = "rgba(236, 230, 219, 0.78)", BRASS = "#e2c08a";

interface Props {
  sidecar: HeroSidecar;
  mask: IdMask | null;
  /** Bumped by the parent whenever styleOf / outlineOf change. */
  styleKey: string;
  styleOf: (slot: number) => SlotStyle;
  /** 0 = no outline, 1 = light (hover), 2 = brass (selected). Pixels on the border of a non-zero group get the colour. */
  outlineOf: (slot: number) => number;
  onHover: (t: StillTarget | null, at: { x: number; y: number } | null) => void;
  onPick: (t: StillTarget | null) => void;
  alt: string;
  /** CSS px covered on the right by a side panel (desktop); the development is centred in the remaining area. */
  insetRight?: number;
  /** CSS px covered at the bottom by a bottom sheet (phone). */
  insetBottom?: number;
  /** Called once the current still has loaded (used by the opening sequence). */
  onReady?: (camera: string) => void;
  /** false = view-only image (no hover, no picking, no highlight). */
  interactive?: boolean;
  /** Horizontal swipe on a touch screen when the image cannot pan further that way: 1 = turn right, -1 = turn left. */
  onSwipe?: (dir: 1 | -1) => void;
  /** Filled with the still's current on-screen rectangle (CSS px in the view box), for the rotation clips. */
  rectRef?: React.MutableRefObject<{ left: number; top: number; width: number; height: number; vw: number; vh: number } | null>;
  /** Lens push towards a selection, from the normal framing (null = no push); recomputed when `focusKey` changes. */
  focusFor?: (base: Crop) => Focus | null;
  focusKey?: string;
  datum?: DatumSpec | null;
  /** Changes whenever the datum's tower, floor or geometry changes (redraw). */
  datumKey?: string;
  leader?: LeaderSpec | null;
  labels?: TowerLabel[] | null;
  /** Changes whenever the labels change (redraw). */
  labelKey?: string;
  /** N6: a time-of-day preset of this same camera, drawn over the Day still and cross-faded (null = Day). Masks are unchanged. */
  light?: string | null;
}
const PUSH_MS = 900;
const near = (a: Crop, b: Crop) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5;

/** Web widths written by make_web_stills.py (visual-test/phase4/web_shots.py: webWidths). */
const WIDTHS = { landscape: [2560, 1600], portrait: [1080, 720] } as const;
interface ImgProps { camera: string; src: string; srcSet: string; sizes: string; style: React.CSSProperties }

export default function RegisteredStill({ sidecar, mask, styleKey, styleOf, outlineOf, onHover, onPick, alt, insetRight = 0, insetBottom = 0, onReady, interactive = true, onSwipe, rectRef, focusFor, focusKey = "", datum = null, datumKey = "", leader = null, labels = null, labelKey = "", light = null }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLCanvasElement | null>(null);
  const hit = useRef<HTMLDivElement>(null);
  const datumRef = useRef<DatumSpec | null>(datum);
  datumRef.current = interactive ? datum : null;
  const leaderRef = useRef<LeaderSpec | null>(leader);
  leaderRef.current = interactive ? leader : null;
  const labelsRef = useRef<TowerLabel[] | null>(labels);
  labelsRef.current = interactive ? labels : null;
  const preview = useRef<number | null>(null);
  const railDrag = useRef(false);
  const [size, setSize] = useState<[number, number]>([0, 0]);
  const [pan, setPan] = useState(0);
  // The still counts as loaded only for the camera that actually finished loading (no stale flag on a camera switch).
  const [loadedCam, setLoadedCam] = useState<string | null>(null);
  // time-of-day layers: the newest is on top; it fades in once decoded, then the ones beneath are dropped. Day = fade the top one out.
  const [tods, setTods] = useState<{ key: string; on: boolean }[]>([]);
  const todKey = light ? `${sidecar.camera}|${light}` : null;
  const todKeyRef = useRef(todKey);
  todKeyRef.current = todKey;
  useEffect(() => {
    setTods((ls) => {
      if (!todKey) return ls.map((l) => ({ ...l, on: false }));
      if (ls.length && ls[ls.length - 1]!.key === todKey) return ls;
      return [...ls.filter((l) => l.on), { key: todKey, on: false }];
    });
  }, [todKey]);
  useEffect(() => {
    // drop layers that are hidden and not the newest (after their fade), and layers of another camera at once
    const t = window.setTimeout(() => setTods((ls) => {
      const mine = ls.filter((l) => l.key.startsWith(sidecar.camera + "|")), top = mine[mine.length - 1];
      const keep = !top ? mine : top.on ? [top] : mine.filter((l) => l.on || (l === top && l.key === todKey));
      return keep.length === ls.length ? ls : keep;
    }), 700);
    return () => window.clearTimeout(t);
  }, [tods, todKey, sidecar.camera]);
  const drag = useRef<{ x: number; pan: number; moved: boolean } | null>(null);
  const [W, H] = sidecar.size;
  const loaded = loadedCam === sidecar.camera;
  // 2026-12-02: a picture that cannot load is said so (with a retry), and the opening is released so the controls still work.
  const [failedCam, setFailedCam] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const failed = failedCam === sidecar.camera;
  // Crossfade: the previous still stays underneath until the new one has loaded.
  const last = useRef<ImgProps | null>(null);
  const [prev, setPrev] = useState<ImgProps | null>(null);
  // Set during render (not in an effect), so no frame is ever committed with the old image gone and the new one not yet loaded.
  const [cam, setCam] = useState(sidecar.camera);
  if (cam !== sidecar.camera) {
    setCam(sidecar.camera);
    setPan(0);
    setPrev(last.current && last.current.camera !== sidecar.camera ? last.current : null);
  }
  useEffect(() => {
    if (!loaded || !prev) return;
    const t = window.setTimeout(() => setPrev(null), 450);
    return () => window.clearTimeout(t);
  }, [loaded, prev]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize([el.clientWidth, el.clientHeight]));
    ro.observe(el);
    setSize([el.clientWidth, el.clientHeight]);
    return () => ro.disconnect();
  }, []);

  const base = useMemo(() => {
    const [vw, vh] = size;
    if (!vw || !vh) return null;
    return focusCrop(W, H, vw, vh, mask?.bbox, pan, insetRight, insetBottom);
  }, [size, mask, pan, W, H, insetRight, insetBottom]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const goal = useMemo(() => (base ? zoomCrop(base, focusFor?.(base)) : null), [base, focusKey]);
  // `crop` is what React last rendered; `live` is what is on screen (they differ only during a push).
  const [crop, setCrop] = useState<Crop | null>(null);
  const live = useRef<Crop | null>(null);
  const img = useRef<HTMLImageElement>(null);
  const animKey = useRef("");
  // Redesign: selections are drawn as clean straight-line rectangles (the bounding box of the group), not as the raster edge of the id mask.
  // Fix phase (BUG-01/02/05): the outline is traced from the group's exact mask pixels (lib/hero/outline.ts), not its bounding box.
  type SelRect = { key: string; polys: Pt[][]; fill: [number, number, number, number]; stroke: [number, number, number, number] | null };
  const selRects = useRef<SelRect[]>([]);
  const selAlpha = useRef(1);
  const selAnim = useRef(0);

  // ---- P7-B3 selection highlight v2 (flag p7hl): one WebGL2 pass over the still (lib/highlight). Off, or when WebGL2 is
  // missing, the legacy canvas layer below is used unchanged. Picking never reads this canvas.
  const hlCanvas = useRef<HTMLCanvasElement>(null);
  const hlRef = useRef<Highlighter | null>(null);
  const hlLive = useRef(false);     // the WebGL pass draws the highlight; the legacy layer is then not built
  const hlSel = useRef(0);          // selected slot at the last style update (a change starts the reveal)
  const hlAnim = useRef<number>(0); // rAF id of the reveal sweep
  const hlP = useRef<HlParams>({ origin: null, reveal: 1, mode: "desktop", dim: HL_TOKENS.dimWithTower });
  const hlDraw = useRef<() => void>(() => {});
  const [hlFlag, setHlFlag] = useState(false);
  const [hlActive, setHlActive] = useState(false);
  const [hlGen, setHlGen] = useState(0);   // bumped when a new pass is created (its styles must be uploaded)
  useEffect(() => { setHlFlag(p7Flags(window.location.search).p7hl); }, []);
  useEffect(() => () => { cancelAnimationFrame(hlAnim.current); }, []);

  // Build the highlight layer in mask space when the styling changes (legacy path only).
  useEffect(() => {
    if (!mask || hlLive.current) return;
    const N = mask.homes + 8;
    const lut = new Uint32Array(N);
    const grp = new Uint8Array(N);
    const little = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
    for (let s = 0; s < N; s++) {
      const [r, g, b, a] = RGBA[styleOf(s)];
      lut[s] = little ? (a << 24) | (b << 16) | (g << 8) | r : (r << 24) | (g << 16) | (b << 8) | a;
      grp[s] = outlineOf(s);
    }
    const { width: w, height: h, slot } = mask;
    const c = layer.current ?? document.createElement("canvas");
    layer.current = c;
    c.width = w; c.height = h;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const img = ctx.createImageData(w, h);
    const px = new Uint32Array(img.data.buffer);
    // Groups drawn as traced outlines: 1 = hover, 2 = selected (outline + fill). Floor bands and the dimming of other towers stay a mask tint.
    const first = new Map<number, number>();            // group -> style of its first member slot
    for (let i = 0; i < slot.length; i++) {
      const s = slot[i]!;
      const gk = grp[s]!;
      if (!gk) { px[i] = lut[s]!; continue; }
      if (!first.has(gk)) first.set(gk, s);
    }
    const rects: SelRect[] = [];
    for (const [gk, s0] of first) {
      const polys = traceOutlines(w, h, slot, (s) => grp[s] === gk).map((o) => o.pts);
      // BUG-09(2): at night the fill is lighter, so lit windows stay visible through the selection (the outline carries the selection)
      const f = RGBA[styleOf(s0)], k = light === "night" ? 0.5 : light === "blue" ? 0.72 : 1;
      if (polys.length) rects.push({ key: `o${gk}`, polys, fill: [f[0], f[1], f[2], Math.round(f[3] * k)], stroke: OUTLINE[gk] ?? null });
    }
    rects.sort((a, b) => (a.key < b.key ? 1 : -1));   // the floor fill (o3) is drawn first, then the selected home (o2), then the hovered one (o1)
    const sig = (l: SelRect[]) => l.map((r) => r.key + ":" + r.polys.map((p) => p.length + "," + p[0]![0] + "," + p[0]![1]).join(";")).join("|");
    const prev = sig(selRects.current);
    selRects.current = rects;
    const now = sig(rects);
    if (now !== prev && selRects.current.length) {            // a new selection fades in over 200 ms
      cancelAnimationFrame(selAnim.current);
      const t0 = performance.now(); selAlpha.current = 0;
      const step = () => { const k = Math.min(1, (performance.now() - t0) / 200); selAlpha.current = 1 - (1 - k) * (1 - k); drawOverlayRef.current(); if (k < 1) selAnim.current = requestAnimationFrame(step); };
      selAnim.current = requestAnimationFrame(step);
    } else selAlpha.current = 1;
    ctx.putImageData(img, 0, 0);
    drawOverlay();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mask, styleKey, hlActive, light]);

  const drawHl = useCallback((c: Crop | null = live.current) => {
    const h = hlRef.current;
    const [vw, vh] = size;
    if (!h || !c || !vw || !vh) return;
    h.draw({ x: c.x, y: c.y, s: c.s, vw, vh, dpr: Math.min(window.devicePixelRatio || 1, 2) });
  }, [size]);
  hlDraw.current = () => drawHl();
  const drawOverlayRef = useRef<() => void>(() => {});
  const drawOverlay = useCallback((c: Crop | null = live.current) => {
    const cv = overlay.current, src = layer.current;
    if (!cv || !c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const [vw, vh] = size;
    if (cv.width !== Math.round(vw * dpr) || cv.height !== Math.round(vh * dpr)) { cv.width = Math.round(vw * dpr); cv.height = Math.round(vh * dpr); }
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (!src && !hlLive.current) return;
    if (hlLive.current) drawHl(c);
    else if (src) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(src, c.x, c.y, c.w, c.h, 0, 0, cv.width, cv.height);
      const kx = cv.width / c.w, ky = cv.height / c.h, lw = Math.max(1.5, 1.5 * dpr);
      for (const r of selRects.current) {
        const path = new Path2D();
        for (const poly of r.polys) {
          poly.forEach(([px, py], i) => { const x = (px - c.x) * kx, y = (py - c.y) * ky; if (i) path.lineTo(x, y); else path.moveTo(x, y); });
          path.closePath();
        }
        ctx.globalAlpha = selAlpha.current;
        if (r.fill[3]) { ctx.fillStyle = `rgba(${r.fill[0]}, ${r.fill[1]}, ${r.fill[2]}, ${r.fill[3] / 255})`; ctx.fill(path); }
        if (r.stroke) {
          const w1 = r.key === "o1" ? lw * 1.8 : lw;   // the hovered home gets a clearly heavier line than the tower rim
          ctx.lineJoin = "round"; ctx.lineWidth = w1;
          ctx.strokeStyle = "rgba(10, 14, 22, 0.35)"; ctx.lineWidth = w1 * 2.4; ctx.stroke(path);   // a faint wider under-line keeps it legible on pale facades
          ctx.lineWidth = w1; ctx.strokeStyle = `rgba(${r.stroke[0]}, ${r.stroke[1]}, ${r.stroke[2]}, ${r.stroke[3] / 255})`; ctx.stroke(path);
        }
        ctx.globalAlpha = 1;
      }
    }
    ctx.save();
    ctx.scale(dpr, dpr);
    drawDatum(ctx, c, vw, datumRef.current, preview.current, hit.current);
    drawLeader(ctx, c, leaderRef.current, box.current);
    drawTowerLabels(ctx, c, vw, labelsRef.current);
    ctx.restore();
  }, [size, drawHl]);
  drawOverlayRef.current = () => drawOverlay();
  useEffect(() => { drawOverlay(crop); }, [drawOverlay, crop]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { preview.current = null; drawOverlay(); }, [datumKey, leader?.box, interactive, labelKey]);

  const place = useCallback((c: Crop) => {
    live.current = c;
    const el = img.current;
    if (el) Object.assign(el.style, { width: `${W * c.s}px`, height: `${H * c.s}px`, left: `${-c.x * c.s}px`, top: `${-c.y * c.s}px` });
    if (rectRef) rectRef.current = { left: -c.x * c.s, top: -c.y * c.s, width: W * c.s, height: H * c.s, vw: size[0], vh: size[1] };
    drawOverlay(c);
  }, [W, H, rectRef, size, drawOverlay]);

  // Move to the goal crop: a jump for a new camera, a resize or a drag; an eased push when only the selection focus changed.
  useEffect(() => {
    if (!goal) return;
    const key = `${sidecar.camera}|${size[0]}x${size[1]}|${pan}|${insetRight}|${insetBottom}`;
    const from = live.current;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const jump = !from || key !== animKey.current || reduce || near(from, goal);
    animKey.current = key;
    if (jump) { live.current = goal; setCrop(goal); return; }
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / PUSH_MS);
      place(lerpCrop(from, goal, easeInOut(t)));
      if (t < 1) raf = requestAnimationFrame(tick); else setCrop(goal);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goal]);

  // Create the WebGL pass for this still (its own canvas element, keyed by camera). Missing field or no WebGL2: legacy path.
  useEffect(() => {
    if (!hlFlag || !interactive || !mask || !hlCanvas.current) { hlLive.current = false; setHlActive(false); return; }
    const cv = hlCanvas.current;
    let cancelled = false;
    hlMaskFor(mask, `/${sidecar.image.id}`).then((m) => {
      if (cancelled) return;
      const h = m ? createHighlighter(cv, m) : null;
      if (!h) { hlLive.current = false; setHlActive(false); return; }
      hlRef.current = h; hlLive.current = true; hlSel.current = 0; setHlActive(true); setHlGen((g) => g + 1);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(hlAnim.current);
      hlRef.current?.dispose(); hlRef.current = null;
    };
  }, [hlFlag, interactive, mask, sidecar.image.id, sidecar.camera]);

  // Styles: one lookup upload per change (no per-pixel CPU work). A new selected home starts the reveal sweep from its centre.
  useEffect(() => {
    const h = hlRef.current;
    if (!h || !mask || !hlActive) return;
    const t0 = performance.now();
    const n = mask.homes + 8;
    const { width, data } = buildLut(n, styleOf);
    let sel = 0;
    for (let i = 1; i < n; i++) if (data[i * 4] === 6) { sel = i; break; }
    const b = sel ? slotBox(mask, `hl:${sel}`, (q) => q === sel) : null;
    const phone = window.matchMedia("(hover: none)").matches;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mode: HlMode = phone ? "phone" : "desktop";
    const origin = b ? { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, r: Math.hypot(b.x1 - b.x0, b.y1 - b.y0) / 2 } : null;
    const dim = sel ? HL_TOKENS.dimWithHome : HL_TOKENS.dimWithTower;
    h.setLut(data, width);
    const changed = sel !== hlSel.current && sel !== 0;
    hlSel.current = sel;
    // A new selection starts the sweep; any other update (hover) leaves a running sweep alone.
    if (changed || sel === 0) cancelAnimationFrame(hlAnim.current);
    const reveal = changed ? (reduce ? 1 : 0) : sel === 0 ? 1 : hlP.current.reveal;
    hlP.current = { ...hlP.current, origin, mode, dim, reveal };
    h.setParams(hlP.current);
    if (changed && !reduce) {
      const start = performance.now();
      const step = (now: number) => {
        const p = revealProgress(now - start, mode, false);
        hlP.current = { ...hlP.current, reveal: p };
        h.setParams(hlP.current);
        hlDraw.current();
        if (p < 1) hlAnim.current = requestAnimationFrame(step);
      };
      hlAnim.current = requestAnimationFrame(step);
    }
    hlDraw.current();
    const ms = performance.now() - t0;
    if (navigator.webdriver) {
      const w = window as unknown as { __p7hlStats?: { updates: number; lastMs: number; maxMs: number } };
      const st = w.__p7hlStats ?? { updates: 0, lastMs: 0, maxMs: 0 };
      st.updates += 1; st.lastMs = ms; st.maxMs = Math.max(st.maxMs, ms);
      w.__p7hlStats = st;
    }
  }, [hlGen, mask, styleOf]);

  const targetAt = useCallback((clientX: number, clientY: number): StillTarget | null => {
    const el = box.current, crop = live.current;
    if (!el || !crop || !mask) return null;
    const r = el.getBoundingClientRect();
    const mx = Math.floor(crop.x + (clientX - r.left) / crop.s);
    const my = Math.floor(crop.y + (clientY - r.top) / crop.s);
    if (mx < 0 || my < 0 || mx >= mask.width || my >= mask.height) return null;
    const s = mask.slot[my * mask.width + mx] ?? 0;
    if (!s) return null;
    return { slot: s, home: mask.homeOf(s), tower: mask.towerOf(s) };
  }, [mask]);

  // Read-only helper for end-to-end tests: screen point (CSS px) of the centre-most visible pixel of a home or tower.
  // Exposed only to automated browsers (navigator.webdriver), never to a normal visitor.
  useEffect(() => {
    if (!mask || !crop || !navigator.webdriver) return;
    const w = window as unknown as { __amayaStill?: unknown };
    w.__amayaStill = {
      shot: sidecar.camera,
      pointFor: (want: { home?: string; tower?: string }) => {
        const el = box.current, crop = live.current; if (!el || !crop) return null;
        const r = el.getBoundingClientRect();
        let best: [number, number] | null = null, bestD = Infinity;
        const cx = crop.x + crop.w / 2, cy = crop.y + crop.h / 2;
        for (let y = Math.ceil(crop.y); y < crop.y + crop.h; y += 2) for (let x = Math.ceil(crop.x); x < crop.x + crop.w; x += 2) {
          const s = mask.slot[y * mask.width + x] ?? 0; if (!s) continue;
          const ok = want.home ? mask.homeOf(s) === want.home : mask.towerOf(s) === want.tower && (!want.home);
          if (!ok) continue;
          const d = (x - cx) ** 2 + (y - cy) ** 2; if (d < bestD) { bestD = d; best = [x, y]; }
        }
        return best ? { x: r.left + (best[0] + 0.5 - crop.x) * crop.s, y: r.top + (best[1] + 0.5 - crop.y) * crop.s } : null;
      },
    };
  }, [mask, crop, sidecar.camera]);

  const onPointerDown = (e: React.PointerEvent) => { drag.current = { x: e.clientX, pan, moved: false }; };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current, crop = live.current;
    if (d && e.pointerType !== "mouse" && crop) {
      const dx = e.clientX - d.x;
      if (Math.abs(dx) > 8) d.moved = true;
      if (d.moved && crop.w < W - 1) setPan(Math.max(-W / 2, Math.min(W / 2, d.pan - dx / crop.s)));
      return;
    }
    if (e.pointerType === "mouse" && interactive) onHover(targetAt(e.clientX, e.clientY), { x: e.clientX, y: e.clientY });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current, crop = live.current;
    drag.current = null;
    if (d?.moved) {
      // A swipe that runs past the edge of the image turns the view (touch only; the arrows do the same on any device).
      const dx = e.clientX - d.x;
      if (onSwipe && crop && e.pointerType !== "mouse" && Math.abs(dx) > 56) {
        const atLeft = crop.x <= 0.5, atRight = crop.x >= W - crop.w - 0.5;
        if (dx < 0 && atRight) onSwipe(1); else if (dx > 0 && atLeft) onSwipe(-1);
      }
      return;
    }
    if (interactive) onPick(targetAt(e.clientX, e.clientY));
  };

  const railLevel = (clientY: number) => {
    const d = datumRef.current, c = live.current, el = box.current;
    if (!d || !c || !el) return null;
    return levelAt(d.geom, c.y + (clientY - el.getBoundingClientRect().top) / c.s);
  };
  const setPreview = (lv: number | null) => {
    if (preview.current === lv) return;
    preview.current = lv; drawOverlay(); datumRef.current?.onPreview(lv);
  };
  const railDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    railDrag.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setPreview(railLevel(e.clientY));
  };
  const railMove = (e: React.PointerEvent<HTMLDivElement>) => { e.stopPropagation(); if (railDrag.current || e.pointerType === "mouse") setPreview(railLevel(e.clientY)); };
  const railUp = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!railDrag.current) return;
    railDrag.current = false;
    const lv = railLevel(e.clientY);
    if (e.pointerType !== "mouse") setPreview(null);
    if (lv !== null) datumRef.current?.onPick(lv);
  };
  const railKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const d = datumRef.current;
    if (!d) return;
    const lv = d.geom.bands.map((b) => b.level).sort((a, b) => a - b);
    const i = d.current === null ? -1 : lv.indexOf(d.current);
    const step: Record<string, number> = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 };
    let j: number | null = null;
    if (e.key in step) j = i < 0 ? (step[e.key]! > 0 ? 0 : lv.length - 1) : Math.max(0, Math.min(lv.length - 1, i + step[e.key]!));
    else if (e.key === "Home") j = 0; else if (e.key === "End") j = lv.length - 1;
    if (j === null) return;
    e.preventDefault(); e.stopPropagation();
    d.onPick(lv[j]!);
  };
  const dLevels = datum ? datum.geom.bands.map((b) => b.level) : [];

  const dispW = crop ? W * crop.s : 0, dispH = crop ? H * crop.s : 0;
  const ws = WIDTHS[sidecar.orientation ?? (W >= H ? "landscape" : "portrait")];
  const cur: ImgProps | null = crop ? {
    camera: sidecar.camera,
    src: `/${sidecar.image.hero}`,
    srcSet: `/${sidecar.image.heroSmall} ${ws[1]}w, /${sidecar.image.hero} ${ws[0]}w`,
    sizes: `${Math.round(dispW)}px`,
    style: { width: dispW, height: dispH, left: -crop.x * crop.s, top: -crop.y * crop.s },
  } : null;
  if (cur && loaded) last.current = cur;
  const lc = live.current ?? crop;
  if (rectRef) rectRef.current = lc ? { left: -lc.x * lc.s, top: -lc.y * lc.s, width: W * lc.s, height: H * lc.s, vw: size[0], vh: size[1] } : null;
  return (
    <div ref={box} className={`still${interactive ? "" : " is-static"}`} data-testid="still" data-shot={sidecar.camera} data-ready={loaded ? "1" : "0"}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
      onPointerLeave={() => onHover(null, null)}>
      {prev && prev.camera !== sidecar.camera && (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={`prev-${prev.camera}`} className="still-img is-loaded is-prev" src={prev.src} srcSet={prev.srcSet} sizes={prev.sizes} alt="" aria-hidden="true" draggable={false} style={prev.style} />
      )}
      {cur && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={`${sidecar.camera}|${retry}`}
          ref={img}
          className={`still-img${loaded ? " is-loaded" : ""}`}
          src={cur.src}
          srcSet={cur.srcSet}
          sizes={cur.sizes}
          alt={alt}
          draggable={false}
          fetchPriority="high"
          onLoad={() => { setFailedCam(null); setLoadedCam(sidecar.camera); onReady?.(sidecar.camera); }}
          onError={() => { setFailedCam(sidecar.camera); onReady?.(sidecar.camera); }}
          style={cur.style}
        />
      )}
      {cur && failed && (
        <div className="still-missing" role="status" data-testid="still-missing">
          <p>This picture is not available right now. The towers, floors and homes below still work.</p>
          <button type="button" className="still-retry" onClick={() => { setFailedCam(null); setRetry((n) => n + 1); }}>Try the picture again</button>
        </div>
      )}
      {cur && loaded && tods.filter((l) => l.key.startsWith(sidecar.camera + "|")).map((l) => {
        const k = l.key.split("|")[1]!, sm = sidecar.image.heroSmall.replace(`/${sidecar.camera}_`, `/${sidecar.camera}_tod_${k}_`);
        return (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={l.key} className={`still-img still-tod${l.on ? " is-on" : ""}`} data-light={k} alt="" aria-hidden="true" draggable={false} style={cur.style} sizes={cur.sizes}
            src={`/${sidecar.image.hero.replace(/\.webp$/, `_tod_${k}.webp`)}`} srcSet={`/${sm} ${ws[1]}w, /${sidecar.image.hero.replace(/\.webp$/, `_tod_${k}.webp`)} ${ws[0]}w`}
            onLoad={(e) => { const el = e.currentTarget; (el.decode ? el.decode() : Promise.resolve()).catch(() => {}).then(() => setTods((ls) => ls.map((x) => (x.key === l.key && x.key === todKeyRef.current ? { ...x, on: true } : x)))); }} />
        );
      })}
      {hlFlag && interactive && <canvas key={sidecar.camera} ref={hlCanvas} className="still-overlay still-hl" aria-hidden="true" />}
      <canvas ref={overlay} className="still-overlay" aria-hidden="true" />
      {interactive && datum && (
        <div ref={hit} className="datum-hit" role="slider" tabIndex={0} aria-label={`Floor of tower ${datum.tower}`} aria-orientation="vertical"
          aria-valuemin={Math.min(...dLevels)} aria-valuemax={Math.max(...dLevels)} aria-valuenow={datum.current ?? undefined}
          aria-valuetext={datum.current === null ? "No floor chosen" : (datum.homesOn(datum.current) ? `Floor ${datum.current}, ${datum.homesOn(datum.current)} homes` : `Floor ${datum.current}, homes being confirmed`)}
          onPointerDown={railDown} onPointerMove={railMove} onPointerUp={railUp}
          onPointerLeave={(e) => { if (e.pointerType === "mouse" && !railDrag.current) setPreview(null); }}
          onPointerCancel={() => { railDrag.current = false; setPreview(null); }} onKeyDown={railKey} />
      )}
    </div>
  );
}

/** Rail position in CSS px for a crop: beside the tower, on the right unless the screen edge is too close. */
function railGeom(c: Crop, vw: number, d: DatumSpec) {
  const sx = (x: number) => (x - c.x) * c.s, sy = (y: number) => (y - c.y) * c.s;
  const right = sx(d.geom.x1) + 16 + 90 < vw;
  const x = right ? sx(d.geom.x1) + 16 : sx(d.geom.x0) - 16;
  const ys = d.geom.bands.map((b) => ({ level: b.level, y: sy(b.y) }));
  return { x, dir: right ? 1 : -1, ys, top: ys[0]!.y, bot: ys[ys.length - 1]!.y, x0: sx(d.geom.x0), x1: sx(d.geom.x1) };
}

function drawDatum(ctx: CanvasRenderingContext2D, c: Crop, vw: number, d: DatumSpec | null, prev: number | null, hit: HTMLDivElement | null) {
  if (!d) return;
  const g = railGeom(c, vw, d), k = g.dir;
  if (hit) {
    const h = Math.max(44, g.bot - g.top + 24);
    Object.assign(hit.style, { left: `${g.x - 22}px`, top: `${(g.top + g.bot) / 2 - h / 2}px`, width: "44px", height: `${h}px` });
  }
  const gap = Math.abs(g.bot - g.top) / Math.max(1, g.ys.length - 1);
  ctx.lineWidth = 1;
  ctx.strokeStyle = STONE;
  ctx.shadowColor = "rgba(8, 10, 14, 0.55)";
  ctx.shadowBlur = 3;
  ctx.beginPath();
  ctx.moveTo(g.x + 0.5, g.top); ctx.lineTo(g.x + 0.5, g.bot);
  const lvMax = Math.max(...g.ys.map((b) => b.level)), lvMin = Math.min(...g.ys.map((b) => b.level));
  for (const b of g.ys) {
    const major = b.level % 5 === 0 || b.level === lvMin || b.level === lvMax;
    const y = Math.round(b.y) + 0.5;
    ctx.moveTo(g.x, y); ctx.lineTo(g.x + k * (major ? 9 : gap > 7 ? 5 : 3), y);
  }
  ctx.stroke();
  ctx.shadowBlur = 0;
  const label = (lv: number, brass: boolean) => {
    const b = g.ys.find((q) => q.level === lv); if (!b) return;
    ctx.strokeStyle = brass ? BRASS : "rgba(236, 230, 219, 0.9)";
    ctx.lineWidth = brass ? 1.2 : 1;
    ctx.beginPath();
    const a = k > 0 ? g.x0 - 6 : g.x1 + 6;
    ctx.moveTo(a, Math.round(b.y) + 0.5); ctx.lineTo(g.x + k * 26, Math.round(b.y) + 0.5);
    ctx.stroke();
    ctx.textAlign = k > 0 ? "left" : "right";
    ctx.lineJoin = "round";
    ctx.font = `15px ${SERIF}`;
    ctx.lineWidth = 3; ctx.strokeStyle = "rgba(10, 12, 16, 0.5)";
    const tx = g.x + k * 30;
    ctx.strokeText(`Floor ${lv}`, tx, b.y + 5);
    ctx.fillStyle = brass ? BRASS : "rgba(236, 230, 219, 0.95)";
    ctx.fillText(`Floor ${lv}`, tx, b.y + 5);
    const n = d.homesOn(lv);
    ctx.font = `11.5px ${SANS}`;
    const sub = n === 0 ? "Homes being confirmed" : `${n} ${n === 1 ? "home" : "homes"}${d.marks.get(lv) === "duplex" ? ", duplex" : d.marks.get(lv) === "villa" ? ", Sky Villa" : ""}`;
    ctx.strokeText(sub, tx, b.y + 21);
    ctx.fillStyle = STONE;
    ctx.fillText(sub, tx, b.y + 21);
  };
  ctx.font = `11px ${SANS}`;
  ctx.textAlign = k > 0 ? "left" : "right";
  for (const b of g.ys) {
    const m = d.marks.get(b.level);
    if (m) { ctx.fillStyle = m === "villa" ? BRASS : "#c9a46a"; ctx.beginPath(); ctx.arc(g.x - k * 4, b.y, 1.8, 0, Math.PI * 2); ctx.fill(); }
    const near = (lv: number | null) => lv !== null && Math.abs(b.level - lv) * gap < 26;
    if (d.numbers && (b.level % 5 === 0 || b.level === lvMin || b.level === lvMax) && !near(d.current) && !near(prev)) {
      ctx.lineWidth = 3; ctx.strokeStyle = "rgba(10, 12, 16, 0.45)"; ctx.lineJoin = "round";
      ctx.strokeText(String(b.level), g.x + k * 13, b.y + 4);
      ctx.fillStyle = STONE;
      ctx.fillText(String(b.level), g.x + k * 13, b.y + 4);
    }
  }
  if (prev !== null && prev !== d.current) label(prev, false);
  if (d.current !== null) label(d.current, true);
}

/** Tower names: disabled — the labels are no longer shown. */
function drawTowerLabels(_ctx: CanvasRenderingContext2D, _c: Crop, _vw: number, _all: TowerLabel[] | null) {
  return;
}

function drawLeader(ctx: CanvasRenderingContext2D, c: Crop, l: LeaderSpec | null, el: HTMLDivElement | null) {
  const r = l?.to(), box = el?.getBoundingClientRect();
  if (!l || !r || !box) return;
  const ax = ((l.box.x0 + l.box.x1) / 2 - c.x) * c.s, ay = ((l.box.y0 + l.box.y1) / 2 - c.y) * c.s;
  const left = r.left - box.left, right = r.right - box.left, top = r.top - box.top, bottom = r.bottom - box.top;
  const toRight = ax > right;
  if (!toRight && ax > left) return;                                   // the home is behind the card: no leader
  const bx = toRight ? right : left, by = Math.max(top + 18, Math.min(bottom - 18, ay));
  ctx.strokeStyle = BRASS; ctx.fillStyle = BRASS; ctx.lineWidth = 1;
  ctx.shadowColor = "rgba(8, 10, 14, 0.5)"; ctx.shadowBlur = 2;
  ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  ctx.beginPath(); ctx.arc(ax, ay, 3.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(bx, by, 2, 0, Math.PI * 2); ctx.fill();
  ctx.shadowBlur = 0;
}
