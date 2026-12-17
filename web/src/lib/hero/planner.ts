"use client";

/*
 * Camera planner (docs/amaya-interior-rethink/09_CAMERA_TRANSITIONS.md, Phase 1). Pure: no DOM, no video, no React. Unit-tested.
 *
 * The camera moves on a graph of views. Each edge is one existing clip, with its seconds and its perceptual length L (degrees of
 * azimuth-equivalent). Since P7-A2 the edges come from the camera-transition spec (web/public/data/camera-spec.json, lib/camera-spec):
 * only records with status "shipped" enter the graph; "to-render" and "disabled" records are data (specExtraEdges lists them with
 * available: false). A journey is the cheapest path in SECONDS, not in hops, so reversal and replanning compare time.
 *
 * Motion law (§5.2 to §5.5), used by the player (lib/hero/OrbitTurn.tsx) through driveRate():
 *   the camera's position along a clip is P(u) = L * ease(u), with ease the cubic in-out the renders were baked with, u = media time / D.
 *   To move at a commanded speed v (arc units per second), the video must play at rate  r = v * D / (L * ease'(u)).
 *   Chained legs get a commanded speed that changes linearly along each leg from the speed the previous leg ended at, so the junction is
 *   velocity-continuous, and the baked rest at each view is played through at up to 16x (its frames are nearly identical there).
 */
import { CAMERA_SPEC, CLIP_INDEX, SPEC_FPS, TOKENS, clipUrlOf, specEdgeFor, type EdgeKind, type SpecEdge } from "@/lib/camera-spec";

/*
 * Clip names (the renders on disk, web/public/media/orbit and fly). orbit.ts re-exports these.
 */
export const LOCATION = "location";
export const turnClip = (set: string, from: number, dir: 1 | -1, n = 4): string => {
  const seg = dir === 1 ? from : (from - 1 + n) % n;
  return `/media/orbit/${set}${seg}_${dir === 1 ? "fwd" : "rev"}.mp4`;
};
export const flyClip = (set: string, view: string, back = false) => `/media/fly/${set}_${view}_${back ? "rev" : "fwd"}.mp4`;
export const locClip = (set: string, stop: number, back = false) => `/media/fly/${set}_loc${stop}_${back ? "rev" : "fwd"}.mp4`;
/** The same move played backwards (every clip is encoded both ways: frame k of one is frame n-1-k of the other). */
export const reverseClip = (url: string) => url.replace(/_(fwd|rev)\.mp4$/, (_m, d: string) => `_${d === "fwd" ? "rev" : "fwd"}.mp4`);

/** Frames per second of every rendered clip (the renders are 24 fps). */
export const FPS = SPEC_FPS;
/** Ring turns: 62 frames each (docs/.../09, §2.1; the spec's turn motion). */
export const TURN_FRAMES = CAMERA_SPEC.motionStyles["turn"]!.frames;
/** Tie-break: a ring turn played backwards costs this much more than forwards, so equal routes go the way round route() takes. */
const BACK_EPS = 1e-6;

/** An edge as the planner uses it. `url` moves the camera from a to b, `back` from b to a. */
export interface EdgeSpec {
  a: string; b: string;
  url: string; back: string;
  seconds: number;
  /** Perceptual length (degrees of azimuth-equivalent). */
  L: number;
  /** Ring turns are listed forwards first so ties go round the same way as route(). */
  ring?: boolean;
  /** false: listed but never used (a clip not rendered yet). */
  available?: boolean;
  /** Only in this orientation set's graph (the P clip of a view is not an edge of the L graph). Omitted: every set. */
  set?: string;
}

/** One step of a journey: the clip, where it lands, and what it costs. */
export interface Leg { url: string; to: string; from: string; seconds: number; L: number }

export interface ViewLike { id: string; stop?: number; hub?: number; orbitSet?: string; role?: string }

/** An edge record of the spec as a planner edge: clip URLs from the naming template, seconds and L from the record. */
function edgeFromRecord(rec: SpecEdge, a: string, b: string): EdgeSpec {
  return { a, b, url: clipUrlOf(CAMERA_SPEC, rec, "fwd"), back: clipUrlOf(CAMERA_SPEC, rec, "rev"), seconds: rec.frames / FPS, L: rec.L };
}

/**
 * The clip graph of one orientation set, from the four sides, the gallery spurs and the pull-ups. Edges come from the spec (keys turn,
 * spur and pullup); a record that is not "shipped" is left out. A view with no record keeps the legacy fallbacks (defaults in the spec).
 * The order of the output is the order of the loops (ring, spurs in views order, pull-ups by stop), which Dijkstra's ties depend on.
 */
export function buildEdges(views: ViewLike[], set: string, n: number, extra: EdgeSpec[] = []): EdgeSpec[] {
  const bySide = new Map<number, ViewLike>();
  for (const v of views) if (v.orbitSet === set && v.stop !== undefined) bySide.set(v.stop, v);
  const out: EdgeSpec[] = [];
  const D = CAMERA_SPEC.defaults;
  for (let k = 0; k < n; k++) {
    const a = bySide.get(k), b = bySide.get((k + 1) % n);
    if (!a || !b) continue;
    const rec = specEdgeFor(set, "turn", k);
    if (rec) { if (rec.status === "shipped") out.push({ ...edgeFromRecord(rec, a.id, b.id), ring: true }); continue; }
    out.push({ a: a.id, b: b.id, url: turnClip(set, k, 1, n), back: reverseClip(turnClip(set, k, 1, n)), seconds: TURN_FRAMES / FPS, L: D.ringL, ring: true });
  }
  for (const g of views) {
    if (g.orbitSet !== set || g.role !== "secondary" || g.hub === undefined) continue;
    const hub = bySide.get(g.hub);
    if (!hub) continue;
    const rec = specEdgeFor(set, "spur", g.id);
    if (rec) { if (rec.status === "shipped") out.push(edgeFromRecord(rec, hub.id, g.id)); continue; }
    out.push({ a: hub.id, b: g.id, url: flyClip(set, g.id), back: flyClip(set, g.id, true), seconds: D.flySeconds, L: D.flyL });
  }
  for (const [k, s] of bySide) {
    const rec = specEdgeFor(set, "pullup", k);
    if (rec) { if (rec.status === "shipped") out.push(edgeFromRecord(rec, s.id, LOCATION)); continue; }
    out.push({ a: s.id, b: LOCATION, url: locClip(set, k), back: locClip(set, k, true), seconds: D.pullupSeconds, L: D.flyL });
  }
  for (const e of extra) if (e.available !== false && (e.set === undefined || e.set === set)) out.push(e);
  return out;
}

/*
 * Edges that are in the spec but not in the app's graph: TOP <-> sky (topsky, status disabled, C-2) and the to-render TOP spokes and
 * the re-timed ring leg (status to-render). Each comes listed with available: false, so buildEdges ignores it. Tests switch one on in a
 * copy (available: true); the app never does until its clip is rendered and its record is shipped.
 */
export function specExtraEdges(set: "L" | "P", kinds: EdgeKind[] = ["topsky"]): EdgeSpec[] {
  return CAMERA_SPEC.edges
    .filter((e) => e.set === set && kinds.includes(e.kind))
    .map((e) => ({ ...edgeFromRecord(e, e.a, e.b), set: e.set, available: e.status === "shipped" ? undefined : false }));
}

/** Cheapest journey in seconds from `from` to `to` (Dijkstra; ties broken by fewer steps, then ring order). Empty when unreachable. */
export function shortestPath(edges: EdgeSpec[], from: string, to: string): Leg[] {
  if (from === to) return [];
  const nodes = new Set<string>();
  for (const e of edges) { nodes.add(e.a); nodes.add(e.b); }
  if (!nodes.has(from) || !nodes.has(to)) return [];
  const cost = new Map<string, number>([[from, 0]]);
  const hops = new Map<string, number>([[from, 0]]);
  const prev = new Map<string, { from: string; leg: Leg }>();
  const done = new Set<string>();
  for (;;) {
    let cur: string | null = null;
    for (const v of cost.keys()) {
      if (done.has(v)) continue;
      if (cur === null || cost.get(v)! < cost.get(cur)! - 1e-12 || (Math.abs(cost.get(v)! - cost.get(cur)!) <= 1e-12 && hops.get(v)! < hops.get(cur)!)) cur = v;
    }
    if (cur === null) return [];
    if (cur === to) break;
    done.add(cur);
    // Location is a destination, never a stop on the way: the map takes over there, so no journey climbs to it and comes back down.
    if (cur === LOCATION && cur !== from) continue;
    for (const e of edges) {
      const fwd = e.a === cur, rev = e.b === cur;
      if (!fwd && !rev) continue;
      const next = fwd ? e.b : e.a;
      const url = fwd ? e.url : e.back;
      const pen = !fwd && e.ring ? BACK_EPS : 0;
      const c = cost.get(cur)! + e.seconds + pen;
      const h = hops.get(cur)! + 1;
      const old = cost.get(next);
      if (old === undefined || c < old - 1e-12 || (Math.abs(c - old) <= 1e-12 && h < hops.get(next)!)) {
        cost.set(next, c); hops.set(next, h);
        prev.set(next, { from: cur, leg: { url, to: next, from: cur, seconds: e.seconds, L: e.L } });
      }
    }
  }
  const legs: Leg[] = [];
  for (let v = to; v !== from; v = prev.get(v)!.from) legs.push(prev.get(v)!.leg);
  return legs.reverse();
}

/** Seconds of the cheapest journey (Infinity when unreachable). */
export function journeySeconds(edges: EdgeSpec[], from: string, to: string): number {
  const p = shortestPath(edges, from, to);
  if (!p.length && from !== to) return Infinity;
  return p.reduce((s, l) => s + l.seconds, 0);
}

/**
 * Turn back or carry on? Both are compared in seconds from the frame on screen (§5.5):
 *   turn back:  the time already spent on the leg (played in reverse back to its origin) + braking + cost(origin -> goal)
 *   carry on:   the time left on the leg + cost(target -> goal)
 * Turning back wins only when it is strictly shorter, so a press the same way as the move never reverses.
 */
export function turnBackIsShorter(p: { elapsed: number; remaining: number; brake: number; fromOrigin: number; fromTarget: number }): boolean {
  return p.elapsed + p.brake + p.fromOrigin < p.remaining + p.fromTarget - 1e-9;
}

// ---------------------------------------------------------------- motion law

/** Slope of the baked cubic in-out (d ease / d u). */
export const easeSlope = (u: number) => { const x = Math.min(1, Math.max(0, u)); return x < 0.5 ? 12 * x * x : 12 * (1 - x) * (1 - x); };
/** Lowest and highest playbackRate the player may ask for (Chrome accepts 1/16 to 16). */
export const RATE_MIN = 1 / 16, RATE_MAX = 16;

/**
 * Playback rate that moves the camera at `v` (arc units per second) on a clip of length `D` seconds and perceptual length `L`, at media
 * progress u. `cap` limits the rate (1 where the clip's own rest is kept, 16 where it is played through).
 */
export function driveRate(p: { v: number; L: number; D: number; u: number; cap: number }): number {
  if (!(p.D > 0) || !(p.L > 0)) return 1;
  const s = easeSlope(p.u);
  const r = s < 1e-9 ? p.cap : (p.v * p.D) / (p.L * s);
  return Math.min(p.cap, Math.max(RATE_MIN, Number.isFinite(r) ? r : p.cap));
}

/** Share of a leg (by progress) over which the speed blends from the speed the camera carries in to the cruise speed. */
export const BLEND_SHARE = 0.15;
/**
 * Commanded speed: `a` (the speed carried in) blends linearly into `b` (the cruise speed) over BLEND_SHARE of progress from `u0`, then
 * holds `b`. A journey has one cruise speed, so the junctions carry it straight through.
 */
export const commandSpeed = (a: number, b: number, u: number, u0 = 0) => {
  const x = Math.min(1, Math.max(0, (u - u0) / BLEND_SHARE));
  return a + (b - a) * x;
};
/**
 * One cruise speed for a whole journey (§5.2): its duration is T = clamp(1.2 + 1.3 sqrt(D), 1.2, 3.8) s with D the journey's perceptual
 * length in quarter turns (a 180 degree turn is 3.0 s). Its speed is that length over T less the ease at both ends. Arc units per second.
 */
export const journeyCruise = (sumL: number) => {
  const T = Math.min(3.8, Math.max(1.2, 1.2 + 1.3 * Math.sqrt(Math.max(0, sumL) / 90)));
  return sumL / Math.max(0.8, T - 0.4);
};

/** Default cruise speed of a leg: its own perceptual length over its clip time, scaled by the chain speed-up. */
export const cruiseSpeed = (L: number, seconds: number, speedUp: number) => (seconds > 0 ? (L / seconds) * speedUp : 0);

/** Reduced motion and time-of-day handling use these: the whole move in one step (no rate control). */
export const BRAKE_MS = TOKENS.timingMs.brake;

/**
 * Perceptual length (degrees of azimuth-equivalent) of the clip at `url`, from the spec. A URL the spec does not list keeps the legacy
 * fallback (defaults.ringL for a ring clip, defaults.flyL otherwise).
 */
export function lengthOf(url: string): number {
  const hit = CLIP_INDEX.get(url);
  if (hit) return hit.L;
  return /\/media\/orbit\/[LP]\d_/.test(url) ? CAMERA_SPEC.defaults.ringL : CAMERA_SPEC.defaults.flyL;
}
/** Clip time in seconds of the clip at `url` (frames / fps, from the spec); the legacy fallback for an unlisted URL. */
export function secondsOf(url: string): number {
  const hit = CLIP_INDEX.get(url);
  if (hit) return hit.seconds;
  return /\/media\/orbit\/[LP]\d_/.test(url) ? TURN_FRAMES / FPS : CAMERA_SPEC.defaults.flySeconds;
}
/** Seconds of a list of legs. */
export const legsSeconds = (legs: { url: string }[]) => legs.reduce((s, l) => s + secondsOf(l.url), 0);
