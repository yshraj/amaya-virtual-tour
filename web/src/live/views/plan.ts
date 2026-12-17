/*
 * View transitions on frame strips (P8 transition spike). Pure: no DOM, no clock.
 *
 * The camera lives on strips of pre-rendered frames: the ring (one frame per degree of azimuth, cyclic) and spokes (one per side,
 * from that side up to the top view). A view is a frame on a strip. A move is one continuous path along one or more strips
 * ("legs"), timed by perceptual length (how much the picture changes per frame, measured on the rendered frames) and eased with a
 * quintic that carries the current velocity, so a new click mid-move bends the motion instead of restarting it.
 */
import { sampleMove } from "../motion/maths";

export type StripKind = "ring" | "spoke" | "approach" | "facade" | "opening";
/** Every strip that is not the ring is a straight run of frames (index 0 to n-1). */

export interface StripDef {
  id: string;
  kind: StripKind;
  /** Frame URLs in strip order. */
  frames: string[];
  /** Perceptual length of each step k -> k+1 (ring: last entry wraps to frame 0). Degree-equivalent units (ring mean = 1). */
  weights: number[];
  /** Frames that are stand-ins (not a render of this position): shown with a visible label. */
  standIn?: boolean[];
  /** Spoke only: the ring index of frame 0 (the side it rises from). */
  fromRing?: number;
  /** Where this strip joins another: its frame `myIndex` is the same picture as frame `at` of `strip` (a rise meets the ring at its foot; a facade strip meets the dolly-in at its floor-15 frame). */
  attach?: { strip: string; at: number; myIndex: number };
  /** Spoke only: the view this rise ends at (several sides can each have a rise to the same view, e.g. "TOP"). */
  toView?: string;
}

export interface ViewDef {
  id: string;
  label: string;
  /** Where the view sits: a frame on a strip. */
  strip: string;
  index: number;
  /** The view's own still at full resolution (a 2560 px picture). Views without one rest on their frame. */
  still?: string;
}

export interface ViewsManifest {
  schema: "amaya.views/1";
  frameSize: [number, number];
  strips: StripDef[];
  views: ViewDef[];
  note?: string;
}

/** A place on a strip (fractional frame index). */
export interface Loc { strip: string; x: number }

/** One leg: a run of frames on one strip, in travel order, with cumulative perceptual length (c[0] = 0). */
export interface Leg { strip: string; idx: number[]; c: number[] }

export interface Move {
  from: Loc;
  to: string; // view id
  legs: Leg[];
  /** Start of each leg in path units. */
  legStart: number[];
  L: number;
  T: number;
  v0: number;
  /** Start coordinate: the fractional offset of the start location from the first frame (keeps a retarget seamless). */
  u0: number;
  /** True when the route goes through another view because a direct strip does not exist yet (spike only). */
  detour: boolean;
  route: string[];
}

export interface Sample {
  u: number;
  vel: number;
  done: boolean;
  /** Global frame keys `${strip}:${index}` and the blend weight of b. */
  a: string;
  b: string;
  w: number;
  /** Fractional frames advanced per second at this instant (for the blend rule). */
  framesPerSec: number;
  /** Perceptual distance between frames a and b (units: ring mean = 1). Blending far-apart frames ghosts. */
  span: number;
}

export const key = (strip: string, i: number) => `${strip}:${i}`;

/** D1: a carried speed may not take the quintic past its end: |v0|*T <= MAX_CARRY*L (the no-overshoot bound measured at 2.505; 2.4 keeps a margin). */
export const MAX_CARRY = 2.4;
/** A brake may run back (against the new direction) at most this far in path units. The ring wraps, so it has frames everywhere; a
 *  rise has frames only as far as its foot (see finish()). */
export const BACK_MAX = 60;
/** Shortest move: a retarget near the end of a path is sped up to this minimum, then its speed is capped instead. */
export const MIN_T = 0.6;

/**
 * The timing and the carried speed for a move of length L: the duration from durationFor(L), shortened when the carried speed
 * would overshoot, and the speed capped when even the shortest move cannot hold it. The quintic then stays on [-back, L]: the
 * picture never runs past the target and never freezes on a clamped frame (ViewPlayer shows the frame at the clamp, so an
 * overshoot reads as a freeze).
 */
export function boundedMove(L: number, v0: number, T0: number, back: number): { T: number; v0: number } {
  let T = T0, v = v0;
  const cap = MAX_CARRY * L;
  // 1. the speed bound: a shorter move first, and when even the shortest move cannot hold the speed, the speed itself is capped
  if (Math.abs(v) * T > cap) T = Math.max(MIN_T, cap / Math.abs(v));
  if (Math.abs(v) * T > cap) v = Math.sign(v) * (cap / T);
  // 2. the path itself: sampled, it must stay on [-back, L] (a numerical guard for the cases the bound does not cover)
  const lim = Math.min(BACK_MAX, back);
  const inside = () => {
    for (let k = 0; k <= 400; k++) {
      const p = sampleMove(0, v, L, T, (k / 400) * T).pos;
      if (p > L + 1e-9 || p < -lim - 1e-9) return false;
    }
    return true;
  };
  for (let i = 0; i < 80 && !inside(); i++) v *= 0.9;
  if (!inside()) v = 0;
  return { T, v0: v };
}

/** Duration in seconds for a path of L degree-equivalents: about 2.0 s for 70, 2.5 s for 180 (cinematic, not slideshow). */
export function durationFor(L: number): number {
  return Math.min(3.2, Math.max(1.1, 1.15 + 1.0 * Math.sqrt(Math.abs(L) / 90)));
}

export class ViewGraph {
  readonly strips = new Map<string, StripDef>();
  readonly views = new Map<string, ViewDef>();
  readonly ringId: string;
  constructor(readonly m: ViewsManifest) {
    for (const s of m.strips) this.strips.set(s.id, s);
    for (const v of m.views) this.views.set(v.id, v);
    const ring = m.strips.find((s) => s.kind === "ring");
    if (!ring) throw new Error("manifest has no ring");
    this.ringId = ring.id;
    // joins: a rise with `fromRing` joins the ring at its foot (frame 0); `attach` is the general form
    for (const st of m.strips) {
      const at = st.attach ?? (st.fromRing !== undefined ? { strip: ring.id, at: st.fromRing, myIndex: 0 } : undefined);
      if (at) this.joins.push([`${st.id}:${at.myIndex}`, `${at.strip}:${at.at}`]);
    }
    // D18: every rise that ends on the same view ends on the same picture: join the tops, so a move from the top to a side rides
    // that side's own rise down (no detour round another rise, no ring)
    const tops = new Map<string, string[]>();
    for (const s of m.strips) if (s.toView && s.frames.length) tops.set(s.toView, [...(tops.get(s.toView) ?? []), `${s.id}:${s.frames.length - 1}`]);
    for (const ids of tops.values()) for (let k = 1; k < ids.length; k++) this.joins.push([ids[0]!, ids[k]!]);
    for (const [a, b] of this.joins) this.union(a, b);
  }

  /** Joins (pairs of node ids that are the same picture) and their union-find, so a place reached by two routes is one place. */
  private readonly joins: [string, string][] = [];
  private readonly parent = new Map<string, string>();
  private find(a: string): string { let r = a; while ((this.parent.get(r) ?? r) !== r) r = this.parent.get(r)!; this.parent.set(a, r); return r; }
  private union(a: string, b: string) { const ra = this.find(a), rb = this.find(b); if (ra !== rb) this.parent.set(ra, rb); }

  /** The frame a view rests on when it has no still: its own frame on its strip. */
  restKey(viewId: string): string | null {
    const v = this.views.get(viewId);
    return v ? key(v.strip, v.index) : null;
  }

  /**
   * Download order for the field, from a strip outward along the joins: coarse frames first (every 8th ring frame, every 4th on the
   * others) so every strip is usable at once, then the remaining frames strip by strip, nearest strips first.
   */
  prefetchPlan(startStrip: string): { coarse: string[]; rest: string[] } {
    const adj = new Map<string, Set<string>>();
    for (const [a, b] of this.joins) {
      const sa = a.split(":")[0]!, sb = b.split(":")[0]!;
      if (sa === sb) continue;
      if (!adj.has(sa)) adj.set(sa, new Set());
      if (!adj.has(sb)) adj.set(sb, new Set());
      adj.get(sa)!.add(sb); adj.get(sb)!.add(sa);
    }
    const order: string[] = [];
    const seen = new Set<string>([startStrip]);
    const queue = [startStrip];
    while (queue.length) {
      const id = queue.shift()!;
      order.push(id);
      for (const nb of adj.get(id) ?? []) if (!seen.has(nb)) { seen.add(nb); queue.push(nb); }
    }
    for (const s of this.strips.keys()) if (!seen.has(s)) order.push(s);
    const coarse: string[] = [], rest: string[] = [];
    for (const id of order) {
      const st = this.strips.get(id)!;
      const step = st.kind === "ring" ? 8 : 4;
      st.frames.forEach((u, i) => (i % step === 0 ? coarse : rest).push(u));
    }
    return { coarse: [...new Set(coarse)], rest: [...new Set(rest)] };
  }

  /** Frames (strip:index) that count as this view: its own frame, the end of every rise that names it, and everything joined to those. */
  private viewNodes(v: ViewDef): string[] {
    const base = [`${v.strip}:${v.index}`];
    for (const st of this.m.strips) if (st.toView === v.id) base.push(`${st.id}:${st.frames.length - 1}`);
    const roots = new Set(base.map((b) => this.find(b)));
    const out = new Set(base);
    for (const [a, b] of this.joins) for (const x of [a, b]) if (roots.has(this.find(x))) out.add(x);
    return [...out];
  }
  /** True when frame i of a strip is the picture of this view. */
  nodeIsView(strip: string, i: number, viewId: string): boolean {
    const v = this.views.get(viewId);
    return !!v && this.viewNodes(v).includes(`${strip}:${i}`);
  }

  ring(): StripDef { return this.strips.get(this.ringId)!; }

  /** A run of frame indices from a to b on a strip (ring: in direction dir, wrapping), with cumulative weights. */
  private run(strip: StripDef, a: number, b: number, dir: 1 | -1): Leg {
    const n = strip.frames.length;
    const idx: number[] = [a];
    const c: number[] = [0];
    let i = a;
    let guard = 0;
    while (i !== b && guard++ < 4 * n) {
      const j = strip.kind === "ring" ? (i + dir + n) % n : i + dir;
      if (j < 0 || j >= n) break;
      const w = dir === 1 ? strip.weights[i]! : strip.weights[j]!;
      idx.push(j);
      c.push(c[c.length - 1]! + w);
      i = j;
    }
    return { strip: strip.id, idx, c };
  }

  /** Ring direction from a to b: the shorter way; an exact tie goes in the + direction (via the north-east side). */
  ringDir(a: number, b: number): 1 | -1 {
    const n = this.ring().frames.length;
    const f = (b - a + n) % n;
    return f <= n - f ? 1 : -1;
  }

  /**
   * Plan a move from a location (fractional, possibly mid-move) to a view.
   * The start location is rounded to the frame the camera is passing (the fractional part is kept as a lead-in offset).
   */
  plan(from: Loc, toView: string, v0 = 0): Move {
    const target = this.views.get(toView);
    if (!target) throw new Error(`unknown view ${toView}`);
    const ring = this.ring();
    const n = ring.frames.length;
    const wrap = (st: StripDef, i: number) => (st.kind === "ring" ? ((i % n) + n) % n : Math.min(st.frames.length - 1, Math.max(0, i)));
    const fs = this.strips.get(from.strip)!;
    const startId = `${fs.id}:${wrap(fs, Math.round(from.x))}`;
    const targetIds = new Set(this.viewNodes(target));
    // nodes: the start, every join end and the target frames; edges: along one strip (cost = perceptual length) and across a join (cost 0)
    const nodes = new Set<string>([startId, ...targetIds]);
    for (const [a, b] of this.joins) { nodes.add(a); nodes.add(b); }
    const at = (id: string) => { const [sid, i] = id.split(":"); return { sid: sid!, i: Number(i) }; };
    const runBetween = (aId: string, bId: string): Leg | null => {
      const A = at(aId), B = at(bId);
      if (A.sid !== B.sid || A.i === B.i) return null;
      const st = this.strips.get(A.sid)!;
      return this.run(st, A.i, B.i, st.kind === "ring" ? this.ringDir(A.i, B.i) : B.i > A.i ? 1 : -1);
    };
    const dist = new Map<string, number>([[startId, 0]]);
    const prev = new Map<string, { from: string; leg: Leg | null }>();
    const done = new Set<string>();
    for (;;) {
      let cur: string | null = null;
      for (const [id, d] of dist) if (!done.has(id) && (cur === null || d < dist.get(cur)!)) cur = id;
      if (cur === null) break;
      done.add(cur);
      if (targetIds.has(cur)) break;
      for (const nb of nodes) {
        if (done.has(nb)) continue;
        let cost: number | null = null, leg: Leg | null = null;
        if (this.find(nb) === this.find(cur)) cost = 0;
        else { leg = runBetween(cur, nb); if (leg) cost = leg.c[leg.c.length - 1]!; }
        if (cost === null) continue;
        const nd = dist.get(cur)! + cost;
        if (nd < (dist.get(nb) ?? Infinity)) { dist.set(nb, nd); prev.set(nb, { from: cur, leg }); }
      }
    }
    let goal: string | null = null;
    for (const id of targetIds) if (dist.has(id) && done.has(id) && (goal === null || dist.get(id)! < dist.get(goal)!)) goal = id;
    if (goal === null) throw new Error(`no route from ${startId} to ${toView}`);
    const legs: Leg[] = [];
    const route: string[] = [];
    for (let cur = goal; cur !== startId;) { const p = prev.get(cur)!; if (p.leg) legs.unshift(p.leg); cur = p.from; }
    for (const l of legs) route.push(l.strip + "@" + l.idx[l.idx.length - 1]);
    // a detour: the route rides the ring to reach a rise that does not start where we are (this side has no rise of its own yet)
    const detour = legs.some((l, k) => this.strips.get(l.strip)!.kind === "ring" && k < legs.length - 1 && this.strips.get(legs[legs.length - 1]!.strip)!.kind !== "ring");
    return this.finish(from, toView, legs, v0, detour, route);
  }

  private finish(from: Loc, to: string, legs: Leg[], v0: number, detour: boolean, route: string[]): Move {
    const kept = legs.filter((l) => l.idx.length > 1);
    if (!kept.length) kept.push(legs[0] ?? { strip: from.strip, idx: [Math.round(from.x)], c: [0] });
    const legStart: number[] = [];
    let L = 0;
    for (const l of kept) { legStart.push(L); L += l.c[l.c.length - 1]!; }
    const l0 = kept[0]!;
    const s0 = this.strips.get(l0.strip)!;
    const dir0 = l0.idx.length > 1 ? Math.sign(this.delta(s0, l0.idx[0]!, l0.idx[1]!)) || 1 : 1;
    // frames behind the start, against the direction of travel (a brake can go back that far and no further)
    const n0 = s0.frames.length;
    const behind = s0.kind === "ring" ? BACK_MAX : dir0 > 0 ? l0.idx[0]! : n0 - 1 - l0.idx[0]!;
    const T0 = L > 0 ? durationFor(L) : 0.001;
    const b = L > 0 ? boundedMove(L, v0, T0, behind) : { T: T0, v0: 0 };
    // the start may sit between frames (a retarget mid-move): express that offset along the first leg's direction
    const u0 = from.strip === l0.strip ? this.fracDelta(s0, l0.idx[0]!, from.x) * dir0 : 0;
    return { from, to, legs: kept, legStart, L, T: b.T, v0: b.v0, u0, detour, route };
  }

  /** Location at path coordinate u (u < 0 extends the first leg backwards; u > L clamps to the end). */
  locate(m: Move, u: number): { a: string; b: string; w: number; strip: string; x: number; span: number } {
    if (u <= 0) {
      const l = m.legs[0]!;
      const s = this.strips.get(l.strip)!;
      const dirFirst = l.idx.length > 1 ? Math.sign(this.delta(s, l.idx[0]!, l.idx[1]!)) : 1;
      // step backwards from the first frame by |u| (unit weight per frame is close enough for the short overshoot)
      const steps = -u;
      const k = Math.floor(steps);
      const f = steps - k;
      const at = (q: number) => this.wrapOrClamp(s, l.idx[0]! - dirFirst * q);
      const a = at(k), b = at(k + 1);
      return { a: key(s.id, a), b: key(s.id, b), w: f, strip: s.id, x: a - dirFirst * f, span: 1 };
    }
    let li = m.legs.length - 1;
    for (let k = 0; k < m.legs.length; k++) {
      if (u < m.legStart[k]! + m.legs[k]!.c[m.legs[k]!.c.length - 1]!) { li = k; break; }
    }
    const l = m.legs[li]!;
    const lu = Math.min(u - m.legStart[li]!, l.c[l.c.length - 1]!);
    let j = 0;
    while (j < l.c.length - 2 && l.c[j + 1]! <= lu) j++;
    const span = l.c[j + 1]! - l.c[j]!;
    const w = j + 1 < l.c.length && span > 0 ? Math.min(1, Math.max(0, (lu - l.c[j]!) / span)) : 0;
    const ia = l.idx[j]!;
    const ib = l.idx[Math.min(j + 1, l.idx.length - 1)]!;
    const s = this.strips.get(l.strip)!;
    const x = ia + this.delta(s, ia, ib) * w;
    return { a: key(l.strip, ia), b: key(l.strip, ib), w, strip: l.strip, x, span };
  }

  private delta(s: StripDef, a: number, b: number): number {
    if (s.kind !== "ring") return b - a;
    const n = s.frames.length;
    const d = (b - a + n) % n;
    return d > n / 2 ? d - n : d;
  }

  /** Signed fractional distance from frame a to position x on a strip (ring: shortest way). */
  private fracDelta(s: StripDef, a: number, x: number): number {
    if (s.kind !== "ring") return x - a;
    const n = s.frames.length;
    let d = (x - a) % n;
    if (d > n / 2) d -= n;
    if (d < -n / 2) d += n;
    return d;
  }

  private wrapOrClamp(s: StripDef, i: number): number {
    const n = s.frames.length;
    return s.kind === "ring" ? ((i % n) + n) % n : Math.min(n - 1, Math.max(0, i));
  }

  /** Sample the move at time t (seconds since the move started). */
  sample(m: Move, t: number): Sample {
    const s = sampleMove(m.u0, m.v0, m.L, m.T, t);
    const loc = this.locate(m, s.pos);
    // frames per second: path units per second divided by the local weight (about 1 unit per ring frame)
    const fps = Math.abs(s.vel) / Math.max(0.25, loc.span);
    return { u: s.pos, vel: s.vel, done: s.done, a: loc.a, b: loc.b, w: loc.w, framesPerSec: fps, span: loc.span };
  }

  /**
   * The frames this move will display, in the order they are first needed, sampled at `hz`.
   * Fast phases show one frame (nearest), slow phases blend two; both are listed so the loader can stay ahead.
   */
  schedule(m: Move, hz = 60): { key: string; t: number }[] {
    const out: { key: string; t: number }[] = [];
    const seen = new Set<string>();
    // Sample 4x finer than the display rate: at peak speed the camera passes about 2.6 frames per refresh, so a grid of one sample per
    // refresh skips frames, and a live clock that does not land on the grid (any frame-time jitter) asked for a frame nobody had
    // scheduled and stalled for good (found in a visible window, where frame times jitter; headless runs landed on the grid).
    const step = hz * 4;
    const n = Math.ceil(m.T * step) + 1;
    for (let k = 0; k <= n; k++) {
      const t = Math.min(m.T, k / step);
      const smp = this.sample(m, t);
      // both bracketing frames, whatever the blend rule shows
      const needed = [displayKeys(smp, hz)[0]!, smp.a, smp.b];
      for (const kk of needed) if (!seen.has(kk)) { seen.add(kk); out.push({ key: kk, t }); }
    }
    return out;
  }

  /** The view a location is at (within half a frame of one of the view's frames, joins included), if any. */
  viewAt(loc: Loc): ViewDef | null {
    for (const v of this.views.values()) {
      for (const id of this.viewNodes(v)) {
        const [sid, i] = id.split(":");
        if (sid === loc.strip) {
          const st = this.strips.get(sid)!;
          const d = st.kind === "ring" ? Math.abs(this.fracDelta(st, Number(i), loc.x)) : Math.abs(Number(i) - loc.x);
          if (d < 0.5) return v;
        }
      }
    }
    return null;
  }

  isStandIn(k: string): boolean {
    const [sid, i] = k.split(":");
    const s = this.strips.get(sid!);
    return !!s?.standIn?.[Number(i)];
  }

  url(k: string): string {
    const [sid, i] = k.split(":");
    return this.strips.get(sid!)!.frames[Number(i)]!;
  }
}

/**
 * Frames to show for a sample: when the camera passes more than about one frame per display refresh, the nearest frame alone
 * (a blend of frames that far apart would ghost); otherwise the two neighbours, blended.
 */
export const MAX_BLEND_SPAN = 1.6;

export function displayKeys(s: Sample, hz: number): string[] {
  const perRefresh = s.framesPerSec / hz;
  // frames further apart than MAX_BLEND_SPAN ghost when blended (measured on the rise, 3 units apart): show the nearest one
  if (perRefresh > 0.85 || s.span > MAX_BLEND_SPAN) return [s.w < 0.5 ? s.a : s.b];
  if (s.w <= 0.001) return [s.a];
  if (s.w >= 0.999) return [s.b];
  return [s.a, s.b];
}
