/*
 * Proxy room shells for the glide (pure). Floors and ceilings are the room rectangles at their level's height; walls run along every room
 * edge with the doors of that level cut out (opening to the top of the door, a lintel above it). Output is in the three.js frame
 * (X east, Y up, Z south), as quads of four corners.
 *
 * Duplex: the upper floor is left open over the double-height void and the stair well; the double-height rooms of the lower level are
 * shelled up to the upper ceiling (the void height is not on the sheet, so this is an assumption). Stair links are not walked on this
 * proxy (they dissolve or play a clip), so the flights themselves are not modelled.
 */
import type { Door, ShellData, Tour, TourNode, TourRoom } from "./model";
import { buildWalkPath, samplePath2, type Pt2 } from "./glide";
import { toThree, type V3 } from "./geometry";
import { FLOOR_TO_FLOOR, heightOf, isStairLink, levelZ, roomLevel } from "./levels";

export type Quad = [V3, V3, V3, V3];
export interface Shell { floors: Quad[]; ceilings: Quad[]; walls: Quad[]; lintels: Quad[]; ceilingOf: Record<string, number>; openedFloors: string[] }

const EDGE_TOL = 0.25;
const DOOR_H = 2.4;

/** Ceiling height above the floor of a room's level: kitchen 2.75 m, others the false ceiling 2.85 m (heights in the data). */
export function ceilingHeight(tour: Tour, roomId: string) {
  if (roomId.includes("kitchen")) return heightOf(tour.heights.kitchen_ceiling_m, 2.75);
  return heightOf(tour.heights.false_ceiling_m, 2.85);
}

/** Double-height rooms of the lower level: shelled up to the upper level's ceiling (assumption, the void height is not drawn). */
const isDoubleHeight = (roomId: string) => roomId.includes("double-height");

/** Wall segments of one edge (a line at `at` along the other axis from a to b) after cutting the doors that open on it. */
export function cutEdge(a: number, b: number, doors: [number, number][]): [number, number][] {
  let segs: [number, number][] = [[a, b]];
  for (const [d0, d1] of doors) {
    const next: [number, number][] = [];
    for (const [s0, s1] of segs) {
      if (d1 <= s0 || d0 >= s1) { next.push([s0, s1]); continue; }
      if (d0 > s0) next.push([s0, d0]);
      if (d1 < s1) next.push([d1, s1]);
    }
    segs = next;
  }
  return segs.filter(([s0, s1]) => s1 - s0 > 0.01);
}

const quad = (p: V3[]): Quad => [toThree(p[0]!), toThree(p[1]!), toThree(p[2]!), toThree(p[3]!)];

/** Share of a rectangle's area inside another rectangle, 0..1. */
export function overlapShare(a: [number, number, number, number], b: [number, number, number, number]): number {
  const w = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const h = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const area = (a[2] - a[0]) * (a[3] - a[1]);
  return area > 0 ? (w * h) / area : 0;
}

export function buildShell(tour: Tour, shell: ShellData | null): Shell {
  const floors: Quad[] = [], ceilings: Quad[] = [], walls: Quad[] = [], lintels: Quad[] = [];
  const ceilingOf: Record<string, number> = {};
  const openedFloors: string[] = [];
  const doors = shell?.doors ?? [];
  const voids = shell?.voids ?? [];
  const stairs = shell?.stairs ?? [];
  const floorToFloor = FLOOR_TO_FLOOR;
  const doorsAt = (axis: "x" | "y", at: number, level: number) =>
    doors.filter((d) => d.axis === axis && Math.abs(d.at - at) <= EDGE_TOL && (d.level === undefined || roomLevelOfDoor(d) === level));
  for (const room of tour.rooms) {
    const lvl = roomLevel(room);
    const [x0, y0, x1, y1] = room.rect;
    const z = levelZ(lvl);
    const up = isDoubleHeight(room.id) && lvl === 0 ? floorToFloor + ceilingHeight(tour, room.id) : ceilingHeight(tour, room.id);
    const top = z + up;
    ceilingOf[room.id] = top;
    // an upper-level floor over the void or the stair well is open (the space the double-height rooms and the stair use)
    const openArea = [...voids, ...stairs].some((r) => overlapShare([x0, y0, x1, y1], [r[0], r[1], r[2], r[3]]) > 0.8);
    if (!(lvl > 0 && openArea)) floors.push(quad([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]]));
    else openedFloors.push(room.id);
    // the ceiling of a lower double-height room is the open void (no ceiling over it, only the walls)
    if (!(isDoubleHeight(room.id) && lvl === 0)) ceilings.push(quad([[x0, y0, top], [x1, y0, top], [x1, y1, top], [x0, y1, top]]));
    const edges: { axis: "x" | "y"; at: number; a: number; b: number }[] = [
      { axis: "x", at: x0, a: y0, b: y1 }, { axis: "x", at: x1, a: y0, b: y1 },
      { axis: "y", at: y0, a: x0, b: x1 }, { axis: "y", at: y1, a: x0, b: x1 },
    ];
    for (const e of edges) {
      const here = doorsAt(e.axis, e.at, lvl).filter((d) => d.span && d.span[1] > e.a && d.span[0] < e.b);
      const spans = here.map((d) => [d.span[0], d.span[1]] as [number, number]);
      for (const [s0, s1] of cutEdge(e.a, e.b, spans)) {
        walls.push(e.axis === "x" ? quad([[e.at, s0, z], [e.at, s1, z], [e.at, s1, top], [e.at, s0, top]]) : quad([[s0, e.at, z], [s1, e.at, z], [s1, e.at, top], [s0, e.at, top]]));
      }
      for (const d of here) {
        const [s0, s1] = d.span;
        if (z + DOOR_H >= top) continue;
        lintels.push(e.axis === "x" ? quad([[e.at, s0, z + DOOR_H], [e.at, s1, z + DOOR_H], [e.at, s1, top], [e.at, s0, top]]) : quad([[s0, e.at, z + DOOR_H], [s1, e.at, z + DOOR_H], [s1, e.at, top], [s0, e.at, top]]));
      }
    }
  }
  return { floors, ceilings, walls, lintels, ceilingOf, openedFloors };
}

function roomLevelOfDoor(d: Door): number {
  if (d.level === undefined) return 0;
  return d.level === "upper" ? 1 : typeof d.level === "number" ? d.level : 0;
}

/** Link ids of the proxy plan: openings a walk needs (labelled `link:`), and the links that cross a third room (cross-fade). */
export interface ProxyPlan { doors: Door[]; fade: Set<string>; thirdRoom: string[] }

const SYN_HALF = 0.45;
const sameAxisDoor = (d: Door, axis: "x" | "y", at: number) => d.axis === axis && Math.abs(d.at - at) <= EDGE_TOL;

/** A pair joined by a stair (its link's via names the stair, or the levels differ). */
export function isStairPair(a: TourNode, b: TourNode): boolean {
  const via = a.links.find((l) => l.to === b.id)?.via ?? b.links.find((l) => l.to === a.id)?.via ?? null;
  return isStairLink(a, b, via);
}

/** Each linked pair once (either direction). */
export function uniquePairs(tour: Tour): [TourNode, TourNode][] {
  const seen = new Set<string>();
  const out: [TourNode, TourNode][] = [];
  for (const a of tour.nodes) for (const l of a.links) {
    const b = tour.nodes.find((n) => n.id === l.to);
    if (!b) continue;
    const key = [a.id, b.id].sort().join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([a, b]);
  }
  return out;
}

/** The walk of a linked pair in tour xy, sampled every 2 cm along its arc: the link's own waypoints, or the opposite link's reversed. */
export function pairPoints(a: TourNode, b: TourNode): Pt2[] {
  const fwd = a.links.find((l) => l.to === b.id)?.walk_waypoints;
  const back = b.links.find((l) => l.to === a.id)?.walk_waypoints;
  const wps: Pt2[] = fwd ? fwd.map((w) => [w[0], w[1]] as Pt2) : back ? back.map((w) => [w[0], w[1]] as Pt2).reverse() : [];
  return samplePath2(buildWalkPath(a.xy, wps, b.xy), 0.02);
}

/** A wall edge of a room on one level: the line `axis = at` between lo and hi (tour xy). */
interface EdgeLine { axis: "x" | "y"; at: number; lo: number; hi: number; tag: string }
const roomEdges = (room: TourRoom): EdgeLine[] => {
  const [x0, y0, x1, y1] = room.rect;
  return [
    { axis: "x", at: x0, lo: y0, hi: y1, tag: `${room.id}.W` }, { axis: "x", at: x1, lo: y0, hi: y1, tag: `${room.id}.E` },
    { axis: "y", at: y0, lo: x0, hi: x1, tag: `${room.id}.S` }, { axis: "y", at: y1, lo: x0, hi: x1, tag: `${room.id}.N` },
  ];
};

/**
 * Where a walk crosses an edge line: the crossings with the arc fraction f of each (0..1). Segments are half-open (a sample on the line is
 * counted once, in the segment that starts there). Crossings in the first or last 2 % of the walk are the room the walk starts or ends in.
 */
export function edgeHits(pts: readonly Pt2[], e: EdgeLine): { p: number; f: number }[] {
  const out: { p: number; f: number }[] = [];
  const n = pts.length - 1;
  if (n < 1) return out;
  const along: 0 | 1 = e.axis === "x" ? 0 : 1;
  const across: 0 | 1 = along === 0 ? 1 : 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i]!, b = pts[i + 1]!;
    if (a[along] === b[along]) continue;
    // half-open: a sample exactly on the line belongs to the segment that starts there
    const t = (e.at - a[along]) / (b[along] - a[along]);
    if (t < 0 || t >= 1) continue;
    const p = a[across] + t * (b[across] - a[across]);
    const f = (i + t) / n;
    if (!(p > e.lo && p < e.hi)) continue;
    if (f <= 0.02 || f >= 0.98) continue;
    out.push({ p, f });
  }
  return out;
}

/**
 * Plans the proxy walks (pure). For each linked pair on one level, the walk (its polyline when the link has walk_waypoints, else the straight
 * line) is tested against the walls of that level. A crossing of a wall of a room the walk starts or ends in gets a synthetic opening (unless a
 * door already covers it). A crossing of any other room's wall makes the link a cross-fade. Stair links (different levels) are never walked.
 */
export function planProxy(tour: Tour, doors: Door[]): ProxyPlan {
  const out: Door[] = [...doors];
  const fade = new Set<string>();
  const thirdRoom: string[] = [];
  const covered = (axis: "x" | "y", at: number, p: number, lvl: number) =>
    doors.some((d) => sameAxisDoor(d, axis, at) && (d.level === undefined || roomLevelOfDoor(d) === lvl) && p > d.span[0] - 0.05 && p < d.span[1] + 0.05);
  const seen = new Set<string>();
  for (const [a, b] of uniquePairs(tour)) {
    const lvl = typeof a.level === "number" ? a.level : 0;
    if (isStairPair(a, b)) continue;   // a stair: not a proxy walk
    const pair = `${a.id}-${b.id}`;
    const ends = new Set([a.room, b.room]);
    const pts = pairPoints(a, b);
    let third = false;
    for (const room of tour.rooms) {
      if (roomLevel(room) !== lvl) continue;
      for (const e of roomEdges(room)) {
        for (const hit of edgeHits(pts, e)) {
          if (covered(e.axis, e.at, hit.p, lvl)) continue;
          if (ends.has(room.id)) {
            const key = `${lvl}${e.axis}${e.at.toFixed(2)}@${hit.p.toFixed(2)}`;
            if (!seen.has(key)) { seen.add(key); out.push({ id: `link:${pair}`, axis: e.axis, at: e.at, span: [hit.p - SYN_HALF, hit.p + SYN_HALF], level: lvl }); }
          } else third = true;
        }
      }
    }
    if (third) { fade.add(`${a.id}>${b.id}`); fade.add(`${b.id}>${a.id}`); thirdRoom.push(pair); }
  }
  return { doors: out, fade, thirdRoom };
}

/** Solid crossings left after the openings, for each pair that glides (should be none). Uses the same walk as planProxy. */
export function solidCrossings(tour: Tour, plan: ProxyPlan): { pair: string; wall: string }[] {
  const bad: { pair: string; wall: string }[] = [];
  for (const [a, b] of uniquePairs(tour)) {
    if (plan.fade.has(`${a.id}>${b.id}`)) continue;
    if (isStairPair(a, b)) continue;
    const lvl = typeof a.level === "number" ? a.level : 0;
    const pts = pairPoints(a, b);
    for (const room of tour.rooms) {
      if (roomLevel(room) !== lvl) continue;
      for (const e of roomEdges(room)) {
        for (const hit of edgeHits(pts, e)) {
          if (!plan.doors.some((d) => sameAxisDoor(d, e.axis, e.at) && (d.level === undefined || roomLevelOfDoor(d) === lvl) && hit.p > d.span[0] - 0.05 && hit.p < d.span[1] + 0.05)) bad.push({ pair: `${a.id}-${b.id}`, wall: e.tag });
        }
      }
    }
  }
  return bad;
}
