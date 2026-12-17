/*
 * Live 3D walk: doors and arrival headings. Pure functions, no three.js and no DOM: tested in node.
 *
 * Doors. The baked model draws every door leaf in the pose the Blender scene gave it (open, flush with a wall) and the leaves are merged into
 * material meshes, so the viewer cuts each leaf out of its mesh at load (viewer.ts) and swings it about its hinge. The hinge, the plan span of the
 * doorway and the modelled swing come from the scene script (visual-test/phase7/interiors_v2/rooms2.py, door_open(axis, fixed, a0, a1, hinge_end,
 * swing, angle)); the open hull is the one in nav.json. Software only: no door is moved, re-hung or re-swung. The main door swings into the vestibule as on the
 * sheet (hinge north, leaf lies against the vestibule north wall in a door pocket) and Bedroom 2's door is in the bay's east wall, hinge north, swinging west
 * (geometry change B2, 2026-12-10; the numbers are the corrected scene's, see docs/amaya-audit-2026-12-10/implementation/staging/APP_DATA_DELTAS.md).
 *
 * `open` angle is the rotation (degrees, counter-clockwise in the plan frame) that the Blender script applied to the CLOSED leaf to reach the pose that
 * is baked. The closed pose is therefore the baked pose rotated by -open about the hinge.
 */
import { WALK_R, clearance, polyWorld, pushOut, type NavObstacle, type Pt, type World } from "./collision";

export interface DoorDef {
  id: string;                 // the scene object name (nav.json obstacle name)
  label: string;
  hinge: Pt;                  // plan point (x east, y north)
  /** leaf length (m) and thickness (m) */
  len: number; t: number;
  /** rotation applied to the closed leaf to reach the baked (open) pose, degrees CCW in the plan */
  open: number;
  /** material name of the leaf in the GLB (the leaf's triangles are found in the mesh that uses it) */
  mat: string;
  /** plan normal of the leaf face that rested against a wall in the baked (open) pose: it has no baked light, so it borrows the other face's (leaves.ts) */
  wallSide?: [number, number];
  /** where the buyer stands to use it: a point on each side of the doorway (plan), used for the "near the door" test and the prompt */
  sides: [Pt, Pt];
  /** the walk node the room behind it belongs to */
  room: string;
}

// axis 'x' (wall runs along y at x = fixed, span y a0..a1) hinge at a1:  hinge (fixed, a1); axis 'y' (wall runs along x at y = fixed, span x a0..a1) hinge at a1: hinge (a1, fixed)
export const DOORS: DoorDef[] = [
  { id: "door_entry", label: "Main door", hinge: [-2.70, 4.88], len: 1.13, t: 0.06, open: 90, mat: "walnut_vx", sides: [[-3.3, 4.3], [-2.0, 4.1]], room: "S1", wallSide: [0, 1] },
  { id: "door_bed1", label: "Bedroom 1 door", hinge: [-0.3725, 2.455], len: 0.8575, t: 0.045, open: 90, mat: "oak_vy", sides: [[-0.8, 3.0], [-0.8, 1.9]], room: "S9", wallSide: [1, 0] },
  { id: "door_bed2", label: "Bedroom 2 door", hinge: [-2.70, 3.58], len: 0.88, t: 0.045, open: -90, mat: "oak_vy", sides: [[-2.0, 3.13], [-3.3, 3.13]], room: "S7", wallSide: [0, 1] },
  { id: "door_toilet2", label: "Toilet 2 door", hinge: [-6.60, 3.705], len: 0.85, t: 0.045, open: -90, mat: "oak_vy", sides: [[-7.0, 3.0], [-7.0, 4.4]], room: "S8", wallSide: [1, 0] },
  { id: "door_bed3_open", label: "Bedroom 3 door", hinge: [0.875, 7.975], len: 0.875, t: 0.045, open: -90, mat: "oak_vy", sides: [[0.44, 7.4], [0.44, 8.6]], room: "S10", wallSide: [1, 0] },
];

export const rad = (d: number) => (d * Math.PI) / 180;

export function rotateAbout(p: Pt, hinge: Pt, deg: number): Pt {
  const c = Math.cos(rad(deg)), s = Math.sin(rad(deg)), dx = p[0] - hinge[0], dy = p[1] - hinge[1];
  return [hinge[0] + dx * c - dy * s, hinge[1] + dx * s + dy * c];
}

/** The baked (open) hull of a door in nav.json, or null. */
export function openHull(nav: { obstacles: NavObstacle[] }, id: string): Pt[] | null {
  return nav.obstacles.find((o) => o.n === id)?.hull ?? null;
}

/** The leaf hull at openness 0 (closed) .. 1 (the baked pose): the baked hull rotated about the hinge by -open * (1 - openness). Convex CCW rectangle. */
export function leafHull(def: DoorDef, baked: Pt[], openness: number): Pt[] {
  if (openness >= 0.999) return baked;
  const ang = -def.open * (1 - openness);
  const h = baked.map((p) => rotateAbout(p, def.hinge, ang));
  // rotating keeps the winding, but the baked hull may be an axis box of a tilted leaf: re-wrap as the convex hull so pushOut's inside test stays valid
  return convexHull(h);
}

function cross(o: Pt, a: Pt, b: Pt) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }
export function convexHull(pts: Pt[]): Pt[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const lo: Pt[] = [], up: Pt[] = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2]!, lo[lo.length - 1]!, q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (up.length >= 2 && cross(up[up.length - 2]!, up[up.length - 1]!, q) <= 0) up.pop(); up.push(q); }
  lo.pop(); up.pop(); return [...lo, ...up];
}

/** Distance (m) from a point to a convex polygon (0 inside). */
export function hullDistance(h: Pt[], x: number, y: number): number {
  let inside = true, best = Infinity;
  for (let i = 0; i < h.length; i++) {
    const a = h[i]!, b = h[(i + 1) % h.length]!, ex = b[0] - a[0], ey = b[1] - a[1], l2 = ex * ex + ey * ey || 1;
    if (ex * (y - a[1]) - ey * (x - a[0]) < 0) inside = false;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / l2));
    best = Math.min(best, Math.hypot(a[0] + ex * t - x, a[1] + ey * t - y));
  }
  return inside ? 0 : best;
}

/** Axis box (plan) of a hull, grown by `m`. */
export function hullBox(h: Pt[], m = 0): { x0: number; y0: number; x1: number; y1: number } {
  const xs = h.map((p) => p[0]), ys = h.map((p) => p[1]);
  return { x0: Math.min(...xs) - m, y0: Math.min(...ys) - m, x1: Math.max(...xs) + m, y1: Math.max(...ys) + m };
}

/** The nearest door the walker is close to and roughly facing (heading in radians, raw viewer yaw: forward = (-sin, cos)). */
export function doorNear(defs: DoorDef[], x: number, y: number, yaw: number, reach = 1.6, cone = 1.05): { def: DoorDef; dist: number } | null {
  let best: { def: DoorDef; dist: number; score: number } | null = null;
  const fx = -Math.sin(yaw), fy = Math.cos(yaw);
  for (const d of defs) {
    const cx = (d.sides[0][0] + d.sides[1][0]) / 2, cy = (d.sides[0][1] + d.sides[1][1]) / 2;   // the doorway's middle
    const dx = cx - x, dy = cy - y, dist = Math.hypot(dx, dy);
    if (dist > reach) continue;
    const ang = Math.acos(Math.max(-1, Math.min(1, (dx * fx + dy * fy) / (dist || 1))));
    if (ang > (dist > 0.5 ? cone : 1.9)) continue;   // polish: even standing in the doorway, a door that is behind you (more than ~110 degrees round) is not the one meant, so its prompt does not linger                                        // beside or behind: not the one meant
    // rank by distance made worse by turning away: the door you face beats a nearer one at your side (the main door and the Bedroom 2 door are 1.07 m apart since B2; they were 0.5 m)
    const a = dist > 0.5 ? ang : 0, score = dist * (1 + 1.5 * a * a);
    if (!best || score < best.score) best = { def: d, dist, score };
  }
  return best ? { def: best.def, dist: best.dist } : null;
}

// ---------------------------------------------------------------------------------------------------------------- arrival headings
/** Distance from (x, y) along `yaw` to the first wall-height obstacle (z1 >= tall), capped. Raw viewer yaw: forward = (-sin yaw, cos yaw). */
export function sightDistance(w: World, z1min: Map<string, number> | null, x: number, y: number, yaw: number, cap = 8, tall = 1.6): number {
  const fx = -Math.sin(yaw), fy = Math.cos(yaw);
  let best = cap;
  for (const p of w.polys) {
    if (z1min && (z1min.get(p.n) ?? 9) < tall) continue;
    for (let i = 0; i < p.h.length; i++) {
      const a = p.h[i]!, b = p.h[(i + 1) % p.h.length]!;
      const ex = b[0] - a[0], ey = b[1] - a[1], den = fx * ey - fy * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((a[0] - x) * ey - (a[1] - y) * ex) / den, u = ((a[0] - x) * fy - (a[1] - y) * fx) / den;
      if (t > 0.02 && u >= 0 && u <= 1 && t < best) best = t;
    }
  }
  return best;
}

/**
 * A heading for arriving in a room that does not face a wall: among 36 headings choose the longest clear sightline to a wall-height obstacle,
 * with a mild pull towards the direction the walker was heading (so an arrival keeps its direction of travel when that is a good view).
 */
export function arrivalYaw(w: World, z1min: Map<string, number>, x: number, y: number, travelYaw: number | null, minClear = 2.2): { yaw: number; clear: number } {
  let best = { yaw: 0, clear: -1, score: -1 };
  for (let k = 0; k < 36; k++) {
    const yaw = (k * Math.PI * 2) / 36 - Math.PI;
    const clear = sightDistance(w, z1min, x, y, yaw);
    const keep = travelYaw === null ? 0 : Math.cos(Math.atan2(Math.sin(yaw - travelYaw), Math.cos(yaw - travelYaw)));
    const score = Math.min(clear, 6) + (clear >= minClear ? 0.9 * keep : 0);
    if (score > best.score) best = { yaw, clear, score };
  }
  return { yaw: best.yaw, clear: best.clear };
}

// ---------------------------------------------------------------------------------------------------------------- W2: using a door (E or a click)
/** What a use of a door did. `ok` is true for 'opening' and 'closing'; the others say why nothing happened, so the page can answer at once. */
export type DoorUseReason = "opening" | "closing" | "too_far" | "blocked_by_walker" | "no_door";
export interface DoorUseResult { ok: boolean; reason: DoorUseReason; doorId: string | null; /** the target to set when ok: 1 open, 0 closed */ target?: 0 | 1 }
export interface DoorUseState { id: string; open: number; target: number; baked: Pt[] }

/**
 * Decide what E (or a click on a leaf) does. Pure: the viewer applies `target` when `ok`. With an id the named door is used if the walker is within `reach`
 * of its doorway; without one the door in front is used (doorNear). Closing is refused while the walker stands where the closed leaf would be
 * ('blocked_by_walker'): the old code set the target anyway and left the door in a half-open "held" state that never resolved.
 */
export function planDoorUse(defs: DoorDef[], states: DoorUseState[], x: number, y: number, yaw: number, id?: string, o: { reach?: number; far?: number } = {}): DoorUseResult {
  const reach = o.reach ?? 1.6, far = o.far ?? 4.5;
  const mid = (d: DoorDef): Pt => [(d.sides[0][0] + d.sides[1][0]) / 2, (d.sides[0][1] + d.sides[1][1]) / 2];
  let def: DoorDef | undefined;
  if (id) {
    def = defs.find((d) => d.id === id);
    if (!def || !states.some((s) => s.id === id)) return { ok: false, reason: "no_door", doorId: id ?? null };
    const m = mid(def); if (Math.hypot(m[0] - x, m[1] - y) > reach) return { ok: false, reason: "too_far", doorId: def.id };
  } else {
    const n = doorNear(defs, x, y, yaw, reach);
    if (n) def = n.def;
    else {
      let best: DoorDef | null = null, bd = far;                            // a door exists but is not in reach or not in front
      for (const d of defs) { const m = mid(d), dd = Math.hypot(m[0] - x, m[1] - y); if (dd < bd) { bd = dd; best = d; } }
      return best ? { ok: false, reason: "too_far", doorId: best.id } : { ok: false, reason: "no_door", doorId: null };
    }
  }
  const st = states.find((s) => s.id === def!.id); if (!st) return { ok: false, reason: "no_door", doorId: def.id };
  if (st.target > 0.5) {                                                     // open or opening: close it, unless the closed leaf would stand on the walker
    if (st.baked.length && hullDistance(leafHull(def, st.baked, 0), x, y) < WALK_R + 0.04) return { ok: false, reason: "blocked_by_walker", doorId: def.id };
    return { ok: true, reason: "closing", doorId: def.id, target: 0 };
  }
  return { ok: true, reason: "opening", doorId: def.id, target: 1 };
}

/**
 * One step of a leaf swinging from openness `from` to `to` (`open` in the result is `to`, or `from` when held) with the walker at `p`. A leaf that would sweep onto the walker pushes them out, along the
 * shortest way out of the new leaf hull and then out of whatever else is there (so never into a wall), at most 0.3 m in one step; if that is not possible
 * (the walker is squeezed between the leaf and a wall) the leaf waits: `held`. Because the walker is pushed every step rather than only while moving
 * (F-1), the result is the same for a walker standing still: they end on the side of the leaf they were on.
 * `others` is the world WITHOUT this door's own polygon.
 */
export function leafSweepStep(others: World, def: DoorDef, baked: Pt[], from: number, to: number, p: Pt, r = WALK_R + 0.04): { open: number; pos: Pt; held: boolean; pushed: boolean } {
  const h = leafHull(def, baked, to);
  if (hullDistance(h, p[0], p[1]) >= r) return { open: to, pos: p, held: false, pushed: false };
  const q = pushOut(others, ...pushOut(polyWorld(def.id, h), p[0], p[1], r), WALK_R);
  const moved = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (moved > 0.3 || hullDistance(h, q[0], q[1]) < r - 0.01 || clearance(others, q[0], q[1]) < WALK_R - 0.02) return { open: from, pos: p, held: true, pushed: false };
  return { open: to, pos: q, held: false, pushed: true };
}
