/*
 * Glide timing and blend maths (pure). A walk is a straight, eased camera path from one node to the next with the heading held,
 * while the panorama that was under the camera cross-fades to the one at the next node (the proxy shows both, with parallax).
 * Retargeting mid-walk keeps the weights that are on screen and starts a new cross-fade from them: no jump.
 */

export const clampN = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
export const smoothstep = (a: number, b: number, x: number) => { const t = clampN((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const smootherstep = (x: number) => { const t = clampN(x, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };

/** Seconds for a walk over `dist` metres: clamp(0.45 + 0.18 * dist, 0.8, 1.1), the ceiling rising 0.12 s per metre beyond 3.6 m. Stair links use their own dissolve (450 ms). */
export const glideSeconds = (dist: number) => clampN(0.45 + 0.18 * dist, 0.8, 1.1 + 0.12 * Math.max(0, dist - 3.6));   // straight links (up to 3.6 m) keep 0.8-1.1 s; a long waypoint route gets more time (about 2 s at 11 m) so it is not a dash
export const DISSOLVE_SECONDS = 0.45;
export const FADE_SECONDS_REDUCED = 0.2;
export const FADE_SECONDS_NOPROXY = 0.35;

/** Weight of the incoming panorama at glide progress p in [0, 1]: it fades in from 0.35 to 0.75 and is exactly 1 at the end. */
export const incomingWeight = (p: number) => (p >= 1 ? 1 : smoothstep(0.35, 0.75, p));

/** Camera position along the walk (eased, straight line). */
export function walkPosition(from: [number, number, number], to: [number, number, number], p: number): [number, number, number] {
  const e = smootherstep(p);
  return [from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e, from[2] + (to[2] - from[2]) * e];
}

export interface Weighted { key: string; w: number }

/**
 * Weights for a glide at progress p. `old` are the panoramas on screen when the glide started (their weights sum to 1); `incoming` is the new
 * one. Old weights scale by (1 - k) and the incoming weight is k = incomingWeight(p), so the sum stays 1 and the start is the screen as it was.
 */
export function blendWeights(old: Weighted[], incoming: string, p: number): Weighted[] {
  const k = incomingWeight(p);
  const out = old.map((o) => ({ key: o.key, w: o.w * (1 - k) }));
  out.push({ key: incoming, w: k });
  return out;
}

/**
 * Keeps at most `max` panoramas in a blend. The lightest one is dropped first (a rapid chain of retargets is the only case; the change is
 * then a small step, not a jump) and the rest are renormalised. Merges duplicates of the same key.
 */
export function capBlend(items: Weighted[], max: number): Weighted[] {
  const merged = new Map<string, number>();
  for (const it of items) if (it.w > 0) merged.set(it.key, (merged.get(it.key) ?? 0) + it.w);
  let list = [...merged].map(([key, w]) => ({ key, w }));
  while (list.length > max) {
    let lo = 0;
    for (let i = 1; i < list.length; i++) if (list[i]!.w < list[lo]!.w) lo = i;
    list.splice(lo, 1);
  }
  const sum = list.reduce((s, x) => s + x.w, 0);
  if (sum > 0) list = list.map((x) => ({ key: x.key, w: x.w / sum }));
  return list;
}

// ---------------------------------------------------------------- heading (arrival faces look_lon) and retarget (WP-T2)

/**
 * A reversal brakes from the current velocity to rest over this long before it travels back. Spec 8.2 gives 250-500 ms (M4) with a 400 ms
 * target; the analyser reads the time until the speed is at 10 % of its value, which is about 0.5 of this, so 450 ms keeps both readings
 * inside the window. (Deviation recorded in the WP-T2 log.)
 */
export const BRAKE_MS = 450;
/** The heading turn is limited to this much per walk; the rest is turned after arrival (spec 7). */
export const MAX_WALK_TURN = 90;
/** The post-arrival look move that finishes the turn. */
export const POST_TURN_S = 0.5;
/** A proxy glide turns the heading in its last 40 % (spec 7); a dissolve turns over its whole length. */
export const PROXY_TURN_START = 0.6;
/** Peak heading rate a turn may reach, degrees per second (the 36-degree D1 -> D2 turn peaked at about 110; Sprint 2026-12-04: bigger turns get longer windows). */
export const MAX_TURN_DPS = 110;
/**
 * Progress at which a proxy glide starts its heading turn: the usual 0.6, or earlier when a large turn would exceed MAX_TURN_DPS in the last 40 %.
 * The ease is the cosine-ramped trapezoid (peak 1 / (1 - 0.25) of the average), so a turn needs |turn| * 1.333 / MAX_TURN_DPS seconds at least.
 */
export function proxyTurnStart(turn: number, walkSeconds: number): number {
  if (!(walkSeconds > 0) || turn === 0) return PROXY_TURN_START;
  const need = (Math.abs(turn) * (1 / 0.75)) / MAX_TURN_DPS;
  return Math.max(0, Math.min(PROXY_TURN_START, 1 - need / walkSeconds));
}
/** Seconds for the post-arrival look turn: POST_TURN_S for small turns, longer for big ones (about 70 degrees per second on average). */
export function postTurnSeconds(delta: number): number {
  return Math.max(POST_TURN_S, Math.min(1.4, Math.abs(delta) / 70));
}

/** Degrees wrapped to (-180, 180]. */
export const wrapDeg = (d: number) => { const r = ((d % 360) + 360) % 360; return r > 180 ? r - 360 : r; };

/**
 * Heading turn split for a walk: `walk` is turned during the walk (at most 90 degrees), `rest` after arrival. Both have the sign of the
 * shortest turn from `held` to `look` (walk + rest = wrapDeg(look - held)).
 */
export function arrivalTurn(held: number, look: number): { walk: number; rest: number } {
  const delta = wrapDeg(look - held);
  const walk = clampN(delta, -MAX_WALK_TURN, MAX_WALK_TURN);
  return { walk, rest: delta - walk };
}

/**
 * Ease in-out for a turn: a cosine-ramped trapezoid velocity profile (ramps of `a` on each end). Its peak speed is 1 / (1 - a) times the
 * average, which keeps the 36-degree D1 -> D2 turn under 2 degrees per frame (M1). Returns 0 at s = 0 and 1 at s = 1, monotonic.
 */
export function turnEase(s: number, a = 0.25): number {
  const x = clampN(s, 0, 1);
  const vmax = 1 / (1 - a);
  if (x < a) return (vmax / 2) * (x - (a / Math.PI) * Math.sin((Math.PI * x) / a));
  if (x <= 1 - a) return vmax * (a / 2 + (x - a));
  return 1 - turnEase(1 - x, a);
}

/** Heading offset (degrees) from the held value at walk progress p: 0 before `win0`, `turn` at the end of the walk. */
export function walkTurnAt(p: number, turn: number, win0: number): number {
  if (turn === 0) return 0;
  return turn * turnEase(clampN((p - win0) / (1 - win0), 0, 1));
}

/** Position offset of a brake along its direction after s = t / BRAKE in [0, 1]: velocity falls linearly from v0 to 0 (no overshoot). */
export const brakeOffset = (v0: number, dur: number, s: number) => { const x = clampN(s, 0, 1); return v0 * dur * (x - (x * x) / 2); };

/** Speed factor of the smootherstep path at progress p: its derivative 30 p^2 (1 - p)^2 (integrates to 1 over [0, 1]). */
export const smootherstepSpeed = (p: number) => { const t = clampN(p, 0, 1); return 30 * t * t * (1 - t) * (1 - t); };

/**
 * What a new room request does while a walk runs (pure; the engine maps it to a walk). The policy (RETARGET_POLICY.md):
 * - `queue`: a film (clip) plays on; the request is applied at its end.
 * - `reverse`: back to the walk's origin during a proxy glide: brake to rest, then travel back along the same path.
 * - `queue-glide`: any other request during a proxy glide, to a node linked from the glide's destination: it plays as the next glide right
 *   after arrival (the engine starts it from the destination).
 * - `queue-fade`: the same during a glide, to a node with no walkable link from the destination (a room-list jump): cross-fades after arrival.
 * - `new`: a fresh walk from where the camera is. Used when nothing runs, during a fade or dissolve (the camera does not travel), and under
 *   reduced motion (a cross-fade at once).
 * The camera is never cross-faded out of the middle of a glide: a glide is always finished before another room is shown.
 */
export type RetargetMode = "queue" | "reverse" | "queue-glide" | "queue-fade" | "new";
export interface RetargetCtx {
  /** reduced motion: no glide is ever running, a request is a cross-fade at once */
  reduced?: boolean;
  /** the request is a forced cross-fade (the level chip): a reversal then waits for the glide to land, like any other request */
  fade?: boolean;
  /** the glide's destination has a walkable link to the target (a glide would follow it) */
  destinationLinksTo?: boolean;
}
export function retargetMode(walking: "none" | "proxy" | "fade" | "dissolve" | "clip", walkOrigin: string | null, target: string, ctx: RetargetCtx = {}): RetargetMode {
  if (walking === "none") return "new";
  if (walking === "clip") return "queue";
  if (walking !== "proxy") return "new";
  if (ctx.reduced) return "new";
  if (walkOrigin === target && !ctx.fade) return "reverse";
  return ctx.destinationLinksTo ? "queue-glide" : "queue-fade";
}

/** Whether a node's links include a walk to `to` (a base id; the link list is the data's). */
export function linksTo(links: readonly { to: string }[] | undefined, to: string): boolean {
  return Boolean(links?.some((l) => l.to === to));
}

// ---------------------------------------------------------------- waypoint paths (WAYPOINT_GLIDE.md)
//
// A link with `walk_waypoints` is walked along a polyline: source -> waypoints -> target, in tour coordinates (x east, y north, metres).
// Each interior corner is rounded with a circular fillet, so the path is lines and arcs and its arc length is exact. The fillet is bounded
// two ways: its tangent length stays within 45 % of the shorter adjacent segment (no fillet ever reaches past a waypoint), and the arc stays
// within ROUND_TOL_M of the waypoint (the sagitta bound r (1 / cos(phi / 2) - 1) <= tol). A link with no waypoints is a 2-point path (the
// straight line of today), so its positions are the old ones.

export type Pt2 = [number, number];
export type PathPiece =
  | { kind: "line"; a: Pt2; b: Pt2; s0: number; len: number }
  | { kind: "arc"; c: Pt2; r: number; th0: number; sweep: number; s0: number; len: number };
export interface WalkPath {
  pieces: PathPiece[];
  length: number;
  start: Pt2;
  end: Pt2;
  /** number of waypoints given (0: a straight link, which extends past its ends for a brake, as it always has) */
  waypoints: number;
  /** largest and summed corner deflection of the waypoint polyline, degrees */
  maxTurnDeg: number;
  sumTurnDeg: number;
}

/** Largest allowed distance of a rounded corner from its waypoint, metres. */
export const ROUND_TOL_M = 0.1;
/** Largest fillet radius, metres (a nearly straight corner would otherwise get a very large one). */
export const FILLET_MAX_R = 1.0;
/** A corner this sharp (deflection, degrees) is kept sharp: a fillet would need a radius under the minimum. */
const FILLET_MIN_R = 0.01;
/** Lead heading: a path whose corners turn this much (largest corner, or sum) makes the heading follow the path tangent. */
export const LEAD_MAX_CORNER_DEG = 30;
export const LEAD_SUM_DEG = 60;
/** Lead heading yaw rate limit, degrees per second, while the heading tracks the path. */
export const LEAD_RATE_DPS = 40;
/** A lead walk opens its turn window earlier than a straight one (progress), so a large turn is spread over the walk, not its last 40 %. */
export const LEAD_TURN_START = 0.35;

const sub2 = (a: Pt2, b: Pt2): Pt2 => [a[0] - b[0], a[1] - b[1]];
const len2 = (a: Pt2) => Math.hypot(a[0], a[1]);
const unit2 = (a: Pt2): Pt2 => { const l = len2(a) || 1; return [a[0] / l, a[1] / l]; };

/**
 * The walk path from `start` through `wps` to `end` (tour xy). Consecutive points closer than 1 mm are merged first. Returns lines and arcs.
 */
export function buildWalkPath(start: Pt2, wps: readonly Pt2[], end: Pt2): WalkPath {
  const raw: Pt2[] = [];
  for (const p of [start, ...wps, end]) {
    const last = raw[raw.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) >= 0.001) raw.push([p[0], p[1]]);
  }
  // the first and last point are the nodes: they stay exact, even if a waypoint was merged into them
  raw[0] = [start[0], start[1]];
  if (raw.length === 1) raw.push([end[0], end[1]]);
  raw[raw.length - 1] = [end[0], end[1]];
  const pieces: PathPiece[] = [];
  let s = 0;
  let cur: Pt2 = raw[0]!;
  let maxTurn = 0, sumTurn = 0;
  const addLine = (a: Pt2, b: Pt2) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l <= 0) return;
    pieces.push({ kind: "line", a, b, s0: s, len: l });
    s += l;
  };
  for (let i = 1; i < raw.length - 1; i++) {
    const v = raw[i]!;
    const d1 = unit2(sub2(v, raw[i - 1]!));
    const d2 = unit2(sub2(raw[i + 1]!, v));
    const cross = d1[0] * d2[1] - d1[1] * d2[0];
    const phi = Math.acos(Math.max(-1, Math.min(1, d1[0] * d2[0] + d1[1] * d2[1])));
    maxTurn = Math.max(maxTurn, phi / DEG_RAD);
    sumTurn += phi / DEG_RAD;
    const adj = Math.min(len2(sub2(v, raw[i - 1]!)), len2(sub2(raw[i + 1]!, v)));
    const tanH = Math.tan(phi / 2);
    const tolR = ROUND_TOL_M / (1 / Math.cos(phi / 2) - 1);
    const r = Math.min(FILLET_MAX_R, tolR, tanH > 0 ? (0.45 * adj) / tanH : Infinity);
    if (phi < 1e-3 || !(r >= FILLET_MIN_R) || !Number.isFinite(r)) {
      // no fillet: the vertex stays (a straight run, or a corner too sharp to round)
      addLine(cur, v);
      cur = v;
      continue;
    }
    const dd = r * tanH;
    const t1: Pt2 = [v[0] - d1[0] * dd, v[1] - d1[1] * dd];
    const t2: Pt2 = [v[0] + d2[0] * dd, v[1] + d2[1] * dd];
    const n: Pt2 = cross > 0 ? [-d1[1], d1[0]] : [d1[1], -d1[0]];
    const c: Pt2 = [t1[0] + n[0] * r, t1[1] + n[1] * r];
    addLine(cur, t1);
    const sweep = Math.sign(cross) * phi;
    pieces.push({ kind: "arc", c, r, th0: Math.atan2(t1[1] - c[1], t1[0] - c[0]), sweep, s0: s, len: r * phi });
    s += r * phi;
    cur = t2;
  }
  addLine(cur, raw[raw.length - 1]!);
  return { pieces, length: s, start: raw[0]!, end: raw[raw.length - 1]!, waypoints: wps.length, maxTurnDeg: maxTurn, sumTurnDeg: sumTurn };
}
const DEG_RAD = Math.PI / 180;

/** Whether the path turns enough for the heading to follow its tangent (see LEAD_*). */
export const isLeadPath = (p: WalkPath) => p.waypoints > 0 && (p.maxTurnDeg >= LEAD_MAX_CORNER_DEG || p.sumTurnDeg >= LEAD_SUM_DEG);

/** The piece holding arc position s (0 <= s <= length). */
function pieceAt(p: WalkPath, s: number): PathPiece {
  let lo = 0, hi = p.pieces.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (p.pieces[mid]!.s0 <= s) lo = mid; else hi = mid - 1;
  }
  return p.pieces[lo]!;
}

/**
 * Point (tour xy) at arc position s. Inside the path it is exact on the lines and arcs. Outside: a straight path (no waypoints) extends its
 * line, as the brake of a reversal always has; a waypoint path stops at its ends.
 */
export function pathPoint2(p: WalkPath, s: number): Pt2 {
  if (p.length <= 0) return p.start;
  if (s <= 0) {
    if (p.waypoints > 0) return p.start;
    const d = unit2(sub2(p.end, p.start));
    return [p.start[0] + d[0] * s, p.start[1] + d[1] * s];
  }
  if (s >= p.length) {
    if (p.waypoints > 0) return p.end;
    const d = unit2(sub2(p.end, p.start));
    return [p.end[0] + d[0] * (s - p.length), p.end[1] + d[1] * (s - p.length)];
  }
  const pc = pieceAt(p, s);
  const u = s - pc.s0;
  if (pc.kind === "line") { const t = u / pc.len; return [pc.a[0] + (pc.b[0] - pc.a[0]) * t, pc.a[1] + (pc.b[1] - pc.a[1]) * t]; }
  const th = pc.th0 + (pc.sweep * u) / pc.len;
  return [pc.c[0] + pc.r * Math.cos(th), pc.c[1] + pc.r * Math.sin(th)];
}

/** Unit tangent (tour xy) of travel at arc position s, for a walk moving in direction `sign` (+1 forward along the path, -1 back). */
export function pathTangent2(p: WalkPath, s: number, sign: number): Pt2 {
  if (p.length <= 0) return [sign, 0];
  const pc = pieceAt(p, Math.min(p.length, Math.max(0, s)));
  if (pc.kind === "line") { const d = unit2(sub2(pc.b, pc.a)); return [d[0] * sign, d[1] * sign]; }
  const th = pc.th0 + (pc.sweep * (Math.min(p.length, Math.max(0, s)) - pc.s0)) / pc.len;
  const sg = Math.sign(pc.sweep) * sign;
  return [-Math.sin(th) * sg, Math.cos(th) * sg];
}

/** Data lon (degrees, the link.lon convention: atan2(-dy, dx)) of the travel direction at arc position s. */
export function pathLon(p: WalkPath, s: number, sign: number): number {
  const d = pathTangent2(p, s, sign);
  return (Math.atan2(-d[1], d[0]) * 180) / Math.PI;
}

/** Position in the three.js frame (X east, Y up, Z south) at arc position s; the height is linear in s between y0 and y1 (the two nodes' eyes). */
export function pathPosition3(p: WalkPath, s: number, y0: number, y1: number): [number, number, number] {
  const q = pathPoint2(p, s);
  const f = p.length > 0 ? Math.min(1, Math.max(0, s / p.length)) : 0;
  const y = f === 0 ? y0 : f === 1 ? y1 : y0 + (y1 - y0) * f;
  return [q[0], y, -q[1]];
}

/** Points along the path at spacing at most `step` (both ends included): for crossing tests against the walls. */
export function samplePath2(p: WalkPath, step: number): Pt2[] {
  const n = Math.max(1, Math.ceil(p.length / step));
  const out: Pt2[] = [];
  for (let i = 0; i <= n; i++) out.push(i === 0 ? p.start : i === n ? p.end : pathPoint2(p, (p.length * i) / n));
  return out;
}

/** Arc position of a walk at progress p: from s0 to s1 with the smootherstep ease (s0 = s1 = 0 for a straight link at rest). */
export const arcAt = (s0: number, s1: number, p: number) => s0 + (s1 - s0) * smootherstep(p);

/**
 * Heading offset (degrees from the held heading) over a walk along a lead path, sampled at n + 1 progress values. Until the turn window opens
 * (progress `win0`, PROXY_TURN_START) the heading tracks the path tangent's lon (relative to held) at no more than LEAD_RATE_DPS, so it
 * never snaps. From `win0` the heading turns from where it has got to towards `turn` with the same ease as today's walkTurnAt, so the total
 * turn is exactly `turn` and no residual is left for the post-arrival look move. Interpolate with tableAt.
 */
export function leadHeadingTable(p: WalkPath, s0: number, s1: number, held: number, turn: number, win0: number, dur: number, n = 160): Float64Array {
  const sign = s1 >= s0 ? 1 : -1;
  const out = new Float64Array(n + 1);
  const step = LEAD_RATE_DPS * (dur / n);
  let x = 0;
  let xTurn = 0;
  for (let i = 0; i <= n; i++) {
    const pr = i / n;
    if (pr <= win0) {
      if (i > 0) x += clampN(wrapDeg(pathLon(p, arcAt(s0, s1, pr), sign) - held) - x, -step, step);
      xTurn = x;
      out[i] = x;
    } else {
      out[i] = xTurn + (turn - xTurn) * turnEase(clampN((pr - win0) / (1 - win0), 0, 1));
    }
  }
  return out;
}

/** Linear interpolation in a table from leadHeadingTable over progress p in [0, 1]. */
export function tableAt(table: Float64Array, p: number): number {
  const n = table.length - 1;
  const f = clampN(p, 0, 1) * n;
  const i = Math.min(n - 1, Math.floor(f));
  const t = f - i;
  return table[i]! + (table[i + 1]! - table[i]!) * t;
}
