"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { coverCrop } from "@/lib/hero/idMask";
import { CAT, type LocationData } from "@/lib/data/location";
import { frameWatch } from "@/lib/hero/presented";

/*
 * Cinematic aerial (Location → Aerial). A pre-rendered approach from above the clouds down to the towers (same Blender scene as the
 * stills, procedural cloud layer composited with real perspective), then the end still with labels. Labels are the same places as
 * the map, projected into the still from its camera by visual-test/phase4/v1/make_aerial.py: places inside the picture are pinned
 * where they are; places outside it get an edge marker pointing their way. Distances are the map's straight-line figures.
 * The surroundings are simplified and indicative; geography is never moved for looks. The factual map stays the reference.
 */
export interface AerialLabel { id: string; u: number; v: number; ahead: boolean }
export interface AerialData {
  size: [number, number];
  still: { src: string; small: string };
  clip: string | null;
  site: { u: number; v: number };
  labels: AerialLabel[];
  note: string;
}

interface Props {
  data: AerialData;
  loc: LocationData;
  category: string;
  onPlace: (id: string) => void;
  insetLeft?: number;
  insetBottom?: number;
}

const EDGE = 26;

export default function AerialView({ data, loc, category, onPlace, insetLeft = 0, insetBottom = 0 }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const vid = useRef<HTMLVideoElement>(null);
  const [size, setSize] = useState<[number, number]>([0, 0]);
  const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [phase, setPhase] = useState<"clip" | "still">(data.clip && !reduce ? "clip" : "still");
  const [stillOk, setStillOk] = useState(false);
  const [run, setRun] = useState(0);
  // The view is see-through (the map underneath) until a frame of the clip is actually on screen (presented, not only decoded:
  // lib/hero/presented.ts): never an empty frame.
  const [clipOk, setClipOk] = useState(false);
  // The still is the approach's last frame: on the first approach it waits until the clip has been on screen (a replay dissolves over it).
  const [clipSeen, setClipSeen] = useState(false);
  useEffect(() => { if (clipOk) setClipSeen(true); }, [clipOk]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize([el.clientWidth, el.clientHeight]));
    ro.observe(el);
    setSize([el.clientWidth, el.clientHeight]);
    return () => ro.disconnect();
  }, []);

  const [W, H] = data.size;
  // Keep the towers in the visible area (beside the desktop panel / above the phone sheet).
  const crop = useMemo(() => {
    const [vw, vh] = size;
    if (!vw || !vh) return null;
    const sc = Math.max(vw / W, vh / H);
    return coverCrop(W, H, vw, vh, data.site.u * W - insetLeft / 2 / sc, data.site.v * H + insetBottom / 2 / sc);
  }, [size, W, H, data.site, insetLeft, insetBottom]);
  const rect = crop ? { left: -crop.x * crop.s, top: -crop.y * crop.s, width: W * crop.s, height: H * crop.s } : null;

  useEffect(() => {
    if (phase !== "clip") return;
    const v = vid.current;
    if (!v) return;
    const w = frameWatch(v);
    const cancel = w.when(() => setClipOk(true), {
      maxMs: 4000,
      fallback: (go) => { const on = () => requestAnimationFrame(() => requestAnimationFrame(go)); if (v.readyState >= 2) on(); else v.addEventListener("loadeddata", on, { once: true }); },
    });
    v.currentTime = 0;
    v.play().catch(() => setPhase("still"));
    return () => { cancel(); w.stop(); };
  }, [phase, run]);

  const byId = useMemo(() => new Map(loc.landmarks.map((l) => [l.id, l])), [loc]);
  const placed = useMemo(() => {
    if (!crop || !rect) return [];
    const [vw, vh] = size;
    const out: { id: string; x: number; y: number; edge: null | { ang: number } }[] = [];
    for (const a of data.labels) {
      const l = byId.get(a.id);
      if (!l || (category !== "all" && l.cat !== category)) continue;
      let x = rect.left + a.u * rect.width, y = rect.top + a.v * rect.height;
      const inside = a.ahead && x > EDGE + insetLeft && x < vw - EDGE && y > 70 && y < vh - EDGE - insetBottom;
      if (inside) { out.push({ id: a.id, x, y, edge: null }); continue; }
      // Edge marker: on the border of the visible area, in the direction of the place from the towers.
      const cx = rect.left + data.site.u * rect.width, cy = rect.top + data.site.v * rect.height;
      let dx = x - cx, dy = y - cy;
      if (!a.ahead) { dx = -dx; dy = -dy; }
      const x0 = EDGE + insetLeft, x1 = vw - EDGE, y0 = 70, y1 = vh - EDGE - insetBottom;
      const k = Math.min(dx > 0 ? (x1 - cx) / dx : dx < 0 ? (x0 - cx) / dx : Infinity, dy > 0 ? (y1 - cy) / dy : dy < 0 ? (y0 - cy) / dy : Infinity);
      x = cx + dx * k; y = cy + dy * k;
      out.push({ id: a.id, x, y, edge: { ang: Math.atan2(dy, dx) } });
    }
    return out;
  }, [crop, rect, size, data, byId, category, insetLeft, insetBottom]);

  const showLabels = phase === "still" && stillOk;
  return (
    <div ref={box} className="aerial" data-testid="aerial" data-phase={phase}>
      {rect && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className={`aerial-still${stillOk && (phase === "still" || clipSeen) ? " is-loaded" : ""}`} src={`/${data.still.src}`} srcSet={`/${data.still.small} 1600w, /${data.still.src} ${W}w`}
          sizes={`${Math.round(rect.width)}px`} alt="Artist's impression: AMAYA from the air, with the surrounding area simplified" draggable={false}
          style={rect} onLoad={() => setStillOk(true)} />
      )}
      {rect && data.clip && phase === "clip" && (
        <video ref={vid} className={`aerial-clip${clipOk ? " is-on" : ""}`} src={`/${data.clip}`} muted playsInline preload="auto" disablePictureInPicture aria-hidden="true"
          style={rect} onEnded={() => setPhase("still")} onError={() => setPhase("still")} />
      )}
      {showLabels && rect && (
        <div className="aerial-labels">
          <div className="aerial-site" style={{ left: rect.left + data.site.u * rect.width, top: rect.top + data.site.v * rect.height }}><span>AMAYA</span></div>
          {placed.map((p) => {
            const l = byId.get(p.id)!;
            return (
              <button key={p.id} className={`aerial-lm${p.edge ? " is-edge" : ""}`} style={{ left: p.x, top: p.y, "--c": CAT[l.cat]?.colour ?? "#555", "--a": p.edge ? `${p.edge.ang}rad` : "0rad" } as React.CSSProperties}
                onClick={() => onPlace(p.id)} aria-label={`${l.name}, ${l.straightKm.toFixed(1)} km in a straight line. Show on the map`}>
                {p.edge && <i className="aerial-arrow" aria-hidden="true" />}
                <span className="aerial-lm-name">{l.name}</span><span className="aerial-lm-km">{l.straightKm.toFixed(1)} km</span>
              </button>
            );
          })}
        </div>
      )}
      {phase === "still" && data.clip && !reduce && (
        <button className="aerial-replay" onClick={() => { setClipOk(false); setRun((r) => r + 1); setPhase("clip"); }}>Replay the approach</button>
      )}
    </div>
  );
}
