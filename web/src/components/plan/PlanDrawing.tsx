"use client";

import { useEffect, useState } from "react";
import type { UnitInfo } from "@/lib/data/register";
import { stepInsideHere as stepInsideHereLabel } from "@/components/experience/text";
import { areasFor } from "@/lib/data/planRooms";
import { getLastRoom } from "@/lib/walk/lastRoom";

/*
 * A home's plan, redrawn from the official sales sheet (visual-test/plans/make_plans.py -> data/plans/<key>.json).
 * The sheets are drawn for the south-east home; the register's four corner homes are exact mirror images of each other
 * (checked: IoU 1.0 between the mirrored south-east footprint and each of the others), so a home in another corner is the
 * same drawing mirrored. Room names and sizes are exactly as printed; no carpet or built-up area is shown. (Sprint 1's whole-room hover areas are button hit areas, not measured areas.)
 */

export type PlanKey = "simplex" | "duplex_lower" | "duplex_upper";
export interface PlanData {
  key: PlanKey;
  title: string;
  position: string;
  shapes: Record<string, [number, number, number, number][]>;
  rooms: { name: string; size: string; kind: string; at: [number, number] }[];
  footprint: [number, number][];
  note: string;
  source: string;
}

const cache = new Map<PlanKey, Promise<PlanData>>();
export function loadPlan(key: PlanKey): Promise<PlanData> {
  let p = cache.get(key);
  if (!p) {
    p = fetch(`/data/plans/${key}.json`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); });
    cache.set(key, p);
    p.catch(() => cache.delete(key));
  }
  return p;
}
export function usePlan(key: PlanKey | null): PlanData | null {
  const [d, setD] = useState<PlanData | null>(null);
  useEffect(() => {
    if (!key) { setD(null); return; }
    let live = true;
    loadPlan(key).then((x) => { if (live) setD(x); }).catch(() => { if (live) setD(null); });
    return () => { live = false; };
  }, [key]);
  return d && d.key === key ? d : null;
}

/** Which sheet shows a home on a level (null: no sheet, e.g. the Sky Villas). */
export function planKeyFor(u: UnitInfo, level: number): PlanKey | null {
  if (u.type === "3BHK") return "simplex";
  if (u.type === "DUPLEX") return level === u.levels[0] ? "duplex_lower" : "duplex_upper";
  return null;
}

/** Mirror signs that take the south-east sheet to a corner. */
export const mirrorFor = (corner: string) => ({ sx: corner.includes("W") ? -1 : 1, sy: corner.includes("N") ? -1 : 1 });

/** Printed size in typographic primes: 15'6"X19'0" -> 15′6″ × 19′0″ (the numbers are not changed). */
export const fmtSize = (s: string) => s.replace(/"/g, "″").replace(/'/g, "′").replace(/\s*[xX]\s*/g, " × ");


/*
 * Label placement (WP-X1, phone plan "Store" finding). The sheet's label anchors are the plan's own data and are not changed.
 * A printed name or size that would run over a partition is moved to the middle of the free space between the nearest walls on
 * its line, or shrunk to fit that space. Labels that already sit clear of every wall are returned unchanged. Rotated labels
 * (narrow rooms) are not adjusted. Text width is an estimate (average glyph width in em); this is a placement guard, not a measure.
 */
export const LABEL_EM = { name: 0.55, size: 0.6 };
const WALL_GAP = 0.06;
export function fitLine(x: number, y0: number, y1: number, text: string, em: number, fs: number,
  walls: { x0: number; x1: number; y0: number; y1: number }[]): { x: number; len?: number } {
  const W = text.length * em * fs;
  let L = -Infinity, R = Infinity;
  for (const w of walls) {
    if (w.y1 < y0 || w.y0 > y1) continue;           // the partition does not reach this line of text
    if (w.x1 <= x && w.x1 > L) L = w.x1;             // nearest wall on the left
    if (w.x0 >= x && w.x0 < R) R = w.x0;             // nearest wall on the right
  }
  if (!isFinite(L) || !isFinite(R)) return { x };    // open on one side: nothing to fit against
  const free = R - L - 2 * WALL_GAP;
  if (W <= free && x - W / 2 >= L + WALL_GAP && x + W / 2 <= R - WALL_GAP) return { x };
  const cx = (L + R) / 2;
  return W <= free ? { x: cx } : { x: cx, len: free };
}

/** Thin, tall partitions of a plan as mirrored edge boxes (x0..x1, y0..y1), for label fitting. */
export function partitions(plan: PlanData, sx: number, sy: number) {
  const out: { x0: number; x1: number; y0: number; y1: number }[] = [];
  for (const [x, y, w, h] of plan.shapes.wall ?? []) {
    const tall = h >= 3 * w && w <= 0.25 && h >= 0.3;
    if (!tall) continue;
    out.push({ x0: Math.min(sx * x, sx * (x + w)), x1: Math.max(sx * x, sx * (x + w)), y0: Math.min(-sy * y, -sy * (y + h)), y1: Math.max(-sy * y, -sy * (y + h)) });
  }
  return out;
}

const ORDER = ["court", "open", "plant", "live", "bed", "wet", "wall"] as const;

/*
 * WP-U2: a room label on the plan is a button when the walkthrough has a viewpoint for that room (the tour node id, lower case as the
 * URL room key). Rooms with no viewpoint stay plain text. Names are the plan's printed names, exactly.
 */
export const TOUR_ROOM: Partial<Record<PlanKey, Record<string, string>>> = {
  simplex: { "Arrival court": "s0", Vestibule: "s1", "Living & dining": "s3", Kitchen: "s5", Balcony: "s6", "Bedroom 2": "s7", "Toilet 2": "s8", "Bedroom 1": "s9", "Bedroom 3": "s10" },
  duplex_lower: { "Arrival court": "d0", Vestibule: "d1", "Double-height living room": "d2", Dining: "d5", Kitchen: "d6", "Double-height balcony": "d7", "Bedroom 1": "d8" },
  duplex_upper: { Landing: "d9", "Bedroom 2": "d10", "Toilet 2": "d11", "Bedroom 3": "d12", "Bedroom 4": "d13", Balcony: "d14" },
};
/** A room printed narrower than 5 ft (60 in) and longer than it is wide: its name runs along the room (J-22). */
const runsAlong = (size: string | null): boolean => {
  const m = size ? /(\d+)'\s*(\d+)"?\s*[xX×]\s*(\d+)'\s*(\d+)/.exec(size) : null;
  if (!m) return false;
  const w = Number(m[1]) * 12 + Number(m[2]), l = Number(m[3]) * 12 + Number(m[4]);
  return w <= 60 && l >= 2 * w;
};

export default function PlanDrawing({ plan, corner, labels, className, title, onRoom, sunHeading }: {
  plan: PlanData; corner: string; labels: boolean; className?: string; title: string;
  /** W5: the sun's heading on this plan, degrees clockwise from the top of the drawing (null or absent: no sun drawn). */
  sunHeading?: number | null;
  /** A room button was chosen: called with the walkthrough room id after the short zoom toward the room (none under reduced motion). */
  onRoom?: (node: string) => void;
}) {
  const [going, setGoing] = useState<{ node: string; at: string } | null>(null);
  // Sprint 1 (B): the whole room is the button. `hot` is the area under the pointer or the focused label; `last` is the room the buyer left the walk from.
  const [hot, setHot] = useState<number | null>(null);
  const areas = labels && onRoom ? areasFor(plan.key) : [];
  const last = areas.length ? getLastRoom() : null;
  const { sx, sy } = mirrorFor(corner);
  // bounds of the home (footprint and every drawn shape), mirrored
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const grow = (x: number, y: number) => { const X = sx * x, Y = -sy * y; if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y; };
  for (const [x, y] of plan.footprint) grow(x, y);
  for (const c of ORDER) for (const [x, y, w, h] of plan.shapes[c] ?? []) { grow(x, y); grow(x + w, y + h); }
  const pad = labels ? 0.6 : 0.25;
  const vb = `${x0 - pad} ${y0 - pad} ${x1 - x0 + 2 * pad} ${y1 - y0 + 2 * pad}`;
  const path = (rs: [number, number, number, number][]) => rs.map(([x, y, w, h]) => {
    const X = Math.min(sx * x, sx * (x + w)), Y = Math.min(-sy * y, -sy * (y + h));
    return `M${X.toFixed(3)} ${Y.toFixed(3)}h${w.toFixed(3)}v${h.toFixed(3)}h${(-w).toFixed(3)}z`;
  }).join("");
  const fp = plan.footprint.map(([x, y]) => `${(sx * x).toFixed(3)},${(-sy * y).toFixed(3)}`).join(" ");
  const bw = x1 - x0 + 2 * pad, bh = y1 - y0 + 2 * pad;
  const walls = partitions(plan, sx, sy);
  const areaOf = (r: PlanData["rooms"][number]) => areas.findIndex((a) => a.name === r.name && a.at[0] === r.at[0] && a.at[1] === r.at[1]);
  const goTo = (r: PlanData["rooms"][number], node: string) => {
    const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || !onRoom) { onRoom?.(node); return; }
    if (going) return;
    // the zoom lands where the buyer will stand in the walk (the stop's marker), not on the label
    const ai = areaOf(r), from = ai >= 0 ? areas[ai]!.start : r.at;
    setGoing({ node, at: `${((sx * from[0] - (x0 - pad)) / bw * 100).toFixed(2)}% ${((-sy * from[1] - (y0 - pad)) / bh * 100).toFixed(2)}%` });
    window.setTimeout(() => { setGoing(null); onRoom(node); }, 600);
  };
  return (
    <svg className={`plandraw${className ? ` ${className}` : ""}${going ? " is-to-room" : ""}`} viewBox={vb} role={onRoom ? "group" : "img"} aria-label={title} preserveAspectRatio="xMidYMid meet"
      style={going ? { transformOrigin: going.at } : undefined}>
      <title>{title}</title>
      {ORDER.map((c) => <path key={c} d={path(plan.shapes[c] ?? [])} className={`pd-${c}`} />)}
      {sunHeading != null && (() => {
        // a warm wash from the sun's side of the drawing to the far side, and the sun on the edge: an illustration of direction only
        const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, r = Math.hypot(bw, bh) / 2, h = (sunHeading * Math.PI) / 180, dx = Math.sin(h), dy = -Math.cos(h);
        const edge = Math.min(Math.abs(bw / 2 / (dx || 1e-9)), Math.abs(bh / 2 / (dy || 1e-9))) - 0.3;
        return (
          <g pointerEvents="none" aria-hidden="true" data-testid="plan-sun" data-heading={Math.round(sunHeading)}>
            <defs><linearGradient id="pd-sunwash" gradientUnits="userSpaceOnUse" x1={cx + dx * r} y1={cy + dy * r} x2={cx - dx * r} y2={cy - dy * r}>
              <stop offset="0" stopColor="#f2c776" stopOpacity="0.34" /><stop offset="0.65" stopColor="#f2c776" stopOpacity="0" />
            </linearGradient></defs>
            <rect x={x0 - pad} y={y0 - pad} width={bw} height={bh} fill="url(#pd-sunwash)" />
            <g transform={`translate(${cx + dx * edge} ${cy + dy * edge})`}>
              {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => <line key={a} x1="0" y1="-0.3" x2="0" y2="-0.5" transform={`rotate(${a})`} className="pd-sun-ray" />)}
              <circle r="0.2" className="pd-sun" />
            </g>
          </g>
        );
      })()}
      {/* the register outline (what the tower highlight uses) only on the small card drawing: on the sheet the walls are the outline */}
      {!labels && <polygon points={fp} className="pd-home" vectorEffect="non-scaling-stroke" />}
      {areas.map((a, i) => {
        const room = plan.rooms.find((r) => r.name === a.name && r.at[0] === a.at[0] && r.at[1] === a.at[1]);
        if (!room) return null;
        return <path key={`area-${i}`} d={path([a.rect])} className={`pd-area${hot === i ? " is-hot" : ""}`} data-testid={`plan-area-${a.node}`} aria-hidden="true"
          onPointerEnter={() => setHot(i)} onPointerLeave={() => setHot((h) => (h === i ? null : h))} onClick={() => goTo(room, a.node)} />;
      })}
      {/* where the walk puts the buyer: a ring and a dot on the stop, with a short line, while a room is under the pointer; the room the buyer left from keeps a quiet dot */}
      {areas.map((a, i) => {
        const showHot = hot === i, showLast = !showHot && last === a.node && areas.findIndex((b) => b.node === a.node) === i && hot === null;
        if (!showHot && !showLast) return null;
        const X = sx * a.start[0], Y = -sy * a.start[1];
        // both tooltip lines go on the side of the marker the room's own name and size are not on, so they never print over each other
        const below = -sy * a.at[1] < Y - 0.15;
        return (
          <g key={`start-${i}`} className={`pd-start${showHot ? " is-hot" : " is-last"}`} pointerEvents="none" aria-hidden="true">
            {showHot && <circle cx={X} cy={Y} r={0.5} className="pd-start-ring" />}
            {/* the way the walk turns you in this room: a cone from the marker (the plan's mirror applied to the direction) */}
            <path className="pd-start-cone" aria-hidden="true" d="M0 0 L-0.62 -1.25 A1.4 1.4 0 0 1 0.62 -1.25 Z" transform={`translate(${X} ${Y}) rotate(${(Math.atan2(sx * Math.sin((a.look * Math.PI) / 180), sy * Math.cos((a.look * Math.PI) / 180)) * 180) / Math.PI})`} />
            <circle cx={X} cy={Y} r={0.17} className="pd-start-dot" />
            <text x={X} y={below ? Y + 0.72 : showHot && !a.lookIn ? Y - 0.72 : Y - 0.36} textAnchor="middle" className="pd-start-tip">{showHot ? (a.lookIn ? "You look in from the door" : "You appear here") : "You were here"}</text>
            {showHot && !a.lookIn && <text x={X} y={below ? Y + 1.12 : Y - 0.34} textAnchor="middle" className="pd-start-sub" data-testid="pd-start-sub">The walk opens facing this way</text>}
          </g>
        );
      })}
      {labels && plan.rooms.filter((r) => r.kind !== "lift" || r.size).map((r, i) => {
        const X = sx * r.at[0], Y = -sy * r.at[1];
        const node = onRoom ? TOUR_ROOM[plan.key]?.[r.name] : undefined;
        const rot = runsAlong(r.size) ? `rotate(-90 ${X.toFixed(3)} ${Y.toFixed(3)})` : undefined;
        const nameY = r.size ? Y - 0.08 : Y + 0.12, sizeY = Y + 0.36;
        const nf = rot ? { x: X } : fitLine(X, nameY - 0.28, nameY + 0.08, r.name, LABEL_EM.name, 0.34, walls);
        const sf = rot || !r.size ? { x: X } : fitLine(X, sizeY - 0.2, sizeY + 0.08, fmtSize(r.size), LABEL_EM.size, 0.24, walls);
        const kids = (
          <>
            <text x={nf.x} y={nameY} textAnchor="middle" className="pd-name" transform={rot} textLength={nf.len} lengthAdjust={nf.len ? "spacingAndGlyphs" : undefined}>{r.name}</text>
            {r.size && <>{" "}<text x={sf.x} y={sizeY} textAnchor="middle" className="pd-size" transform={rot} textLength={sf.len} lengthAdjust={sf.len ? "spacingAndGlyphs" : undefined}>{fmtSize(r.size)}</text></>}
          </>
        );
        if (!node) return <g key={i} className={`pd-room pd-room-${r.kind}`}>{kids}</g>;
        return (
          // the name contains the visible text (name and printed size), as axe's label-in-name rule needs
          <g key={i} className={`pd-room pd-room-${r.kind} is-button${areaOf(r) >= 0 && areaOf(r) === hot ? " is-hot" : ""}`} role="button" tabIndex={0}
            onPointerEnter={() => areaOf(r) >= 0 && setHot(areaOf(r))} onPointerLeave={() => setHot(null)} onFocus={() => areaOf(r) >= 0 && setHot(areaOf(r))} onBlur={() => setHot(null)}
            aria-label={`${stepInsideHereLabel(r.name)}${r.size ? ` ${fmtSize(r.size)}` : ""}`}
            onClick={() => goTo(r, node)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); goTo(r, node); } }}>
            {kids}
          </g>
        );
      })}
    </svg>
  );
}
