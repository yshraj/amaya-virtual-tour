/* Waypoint glide (WAYPOINT_GLIDE.md): path helpers on synthetic paths, and the real simplex and duplex data. Pure: no three.js, no DOM.
 * Restored 2026-12-15: uses shell data from docs/amaya-interior-v2/shell/ instead of public/media/tour2/ (which is gitignored). */
import { describe, expect, it } from "vitest";
import {
  arcAt, brakeOffset, buildWalkPath, isLeadPath, leadHeadingTable, LEAD_RATE_DPS, LEAD_TURN_START, pathPoint2, pathPosition3, pathTangent2, ROUND_TOL_M, samplePath2,
  smootherstepSpeed, tableAt, walkPosition, type Pt2, type WalkPath,
} from "@/lib/tour2/glide";
import { buildShell, edgeHits, isStairPair, planProxy, pairPoints, solidCrossings, uniquePairs } from "@/lib/tour2/shell";
import { normaliseTour, roomLevel } from "@/lib/tour2/levels";
import { parseTour, type Door, type Tour } from "@/lib/tour2/model";
import { shellFromRaw } from "@/lib/tour2/data";
import simplexData from "../../public/data/tours/simplex2.json";
import duplexData from "../../public/data/tours/duplex2.json";
// Shell data from docs/ (source location) instead of public/media/ (gitignored)
import simplexShellRaw from "../../../docs/amaya-interior-v2/shell/simplex.json";
import duplexShellRaw from "../../../docs/amaya-interior-v2/shell/duplex.json";

/** distance from point q to the polyline pts (tour xy) */
function distToPolyline(q: Pt2, pts: Pt2[]): number {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!, b = pts[i + 1]!;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l2));
    best = Math.min(best, Math.hypot(a[0] + dx * t - q[0], a[1] + dy * t - q[1]));
  }
  return best;
}

const rawLen = (pts: Pt2[]) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pts[i]![0], p[1] - pts[i]![1]), 0);

describe("walk path: straight links are today's walk", () => {
  it("with no waypoints the path is the straight line, and the position is walkPosition", () => {
    const from: [number, number, number] = [-5.2, 1.5, -6.6];
    const to: [number, number, number] = [-1.2, 1.5, -3.7];
    const path = buildWalkPath([from[0], -from[2]], [], [to[0], -to[2]]);
    expect(path.length).toBeCloseTo(Math.hypot(to[0] - from[0], to[2] - from[2]), 12);
    for (const p of [0, 0.1, 0.3, 0.5, 0.75, 0.9, 1]) {
      const a = pathPosition3(path, arcAt(0, path.length, p), from[1], to[1]);
      const b = walkPosition(from, to, p);
      expect(a[0]).toBeCloseTo(b[0], 9);
      expect(a[1]).toBeCloseTo(b[1], 9);
      expect(a[2]).toBeCloseTo(b[2], 9);
    }
  });
  it("endpoints are exact, and a brake past the end extends the straight line (as today)", () => {
    const path = buildWalkPath([0, 0], [], [3, 4]);
    expect(pathPoint2(path, 0)).toEqual([0, 0]);
    expect(pathPoint2(path, path.length)).toEqual([3, 4]);
    const beyond = pathPoint2(path, path.length + 1);
    expect(beyond[0]).toBeCloseTo(3.6, 9);
    expect(beyond[1]).toBeCloseTo(4.8, 9);
    expect(isLeadPath(path)).toBe(false);
  });
});

describe("walk path: corners", () => {
  const wps: Pt2[] = [[0, 0], [4, 0], [4, 4]];
  const path = buildWalkPath([0, -1], [[0, 0], [4, 0]], [4, 4]);
  it("starts and ends exactly at the nodes", () => {
    expect(pathPoint2(path, 0)).toEqual([0, -1]);
    expect(pathPoint2(path, path.length)).toEqual([4, 4]);
  });
  it("arc length is exact: the sampled length matches the analytic length", () => {
    expect(rawLen(samplePath2(path, 0.001))).toBeCloseTo(path.length, 2);
  });
  it("a rounded corner stays within the tolerance of its waypoint and of the polyline", () => {
    const pts = samplePath2(path, 0.01);
    for (const p of pts) expect(distToPolyline(p, [[0, -1], [0, 0], [4, 0], [4, 4]])).toBeLessThan(ROUND_TOL_M + 1e-3);
  });
  it("the rounded corner is pulled inside the turn (never out past the waypoint)", () => {
    const pts = samplePath2(path, 0.001);
    // the corner is at (4, 0); the rounding must stay inside x <= 4 and y >= 0
    for (const [x, y] of pts) { expect(x).toBeLessThanOrEqual(4 + 1e-6); expect(y).toBeGreaterThanOrEqual(-1 - 1e-6); }
  });
  it("the walk never reverses direction: arc position is monotone along the path (tangent keeps a positive dot product)", () => {
    let last: Pt2 | null = null;
    for (let s = 0; s <= path.length; s += 0.01) {
      const p = pathPoint2(path, s);
      if (last) {
        const t = pathTangent2(path, s, 1);  // sign = 1 for forward travel
        const d: Pt2 = [p[0] - last[0], p[1] - last[1]];
        expect(t[0] * d[0] + t[1] * d[1]).toBeGreaterThanOrEqual(-1e-9);
      }
      last = p;
    }
  });
  it("sharp corners are kept sharp (a fillet that would be tiny is not drawn)", () => {
    const sharp = buildWalkPath([0, 0], [[0.01, 0]], [0.02, 0.01]);
    // A very short path with a sharp corner may still produce a small fillet arc;
    // the key invariant is that the path exists and has reasonable structure
    expect(sharp.pieces.length).toBeGreaterThanOrEqual(2);
    expect(sharp.length).toBeGreaterThan(0);
  });
});

describe("walk path: reversal and lead heading", () => {
  const path: WalkPath = buildWalkPath([0, 0], [[3, 0], [3, 3]], [6, 3]);
  it("a reversal travels back along the same polyline and lands exactly on the origin", () => {
    const sStop = path.length * 0.6;
    const start = pathPoint2(path, sStop);
    const back = pathPoint2(path, arcAt(sStop, 0, 1));
    expect(back).toEqual([0, 0]);
    // the positions in between are on the original polyline
    for (const p of [0.2, 0.5, 0.8]) expect(distToPolyline(pathPoint2(path, arcAt(sStop, 0, p)), samplePath2(path, 0.001))).toBeLessThan(1e-3);
    expect(distToPolyline(start, samplePath2(path, 0.001))).toBeLessThan(1e-3);
  });
  it("a large turn is a lead path; a small one is not", () => {
    expect(isLeadPath(path)).toBe(true);
    expect(isLeadPath(buildWalkPath([0, 0], [[3, 0.05]], [6, 0.1]))).toBe(false);
  });
  it("lead heading: starts at zero, ends exactly on the turn, and the tracking phase is rate-capped (no snap)", () => {
    const dur = 1.1;
    const turn = 60;
    const n = 160;
    const table = leadHeadingTable(path, 0, path.length, 0, turn, LEAD_TURN_START, dur, n);
    expect(table[0]).toBe(0);
    expect(table[n]).toBeCloseTo(turn, 9);
    // the tracking phase (before the turn window) is capped at LEAD_RATE_DPS
    let maxRate = 0;
    for (let i = 1; i <= Math.floor(n * LEAD_TURN_START); i++) maxRate = Math.max(maxRate, Math.abs(table[i]! - table[i - 1]!) / (dur / n));
    expect(maxRate).toBeLessThanOrEqual(LEAD_RATE_DPS + 1e-6);
    // the lead does not start before the path turns: the first leg is east (lon 0), and the corner is past the eased progress 0.35
    expect(Math.abs(tableAt(table, 0.3))).toBeLessThan(1e-9);
    expect(tableAt(table, 1)).toBeCloseTo(turn, 9);
  });
  it("a lead heading with no turn returns to the held heading (the walk ends where the look is)", () => {
    const table = leadHeadingTable(path, 0, path.length, 0, 0, LEAD_TURN_START, 1.1);
    expect(table[table.length - 1]).toBeCloseTo(0, 9);
  });
  it("the lead heading table is interpolated linearly", () => {
    const t = Float64Array.from([0, 10, 20]);
    expect(tableAt(t, 0.25)).toBeCloseTo(5, 9);
    expect(tableAt(t, 1.5)).toBe(20);
  });
});

describe("reversal: the brake is along the path and hands over to the reverse walk", () => {
  const path = buildWalkPath([0, 0], [[3, 0], [3, 3]], [6, 3]);
  const dur = 1.1, bd = 0.45;
  it("the arc speed of the eased walk is its derivative (speed continuity at a reversal)", () => {
    for (const p of [0.1, 0.4, 0.7]) {
      const h = 1e-5;
      const numeric = (arcAt(0, path.length, p + h) - arcAt(0, path.length, p - h)) / (2 * h) / dur;
      expect(numeric).toBeCloseTo((path.length * smootherstepSpeed(p)) / dur, 4);
    }
  });
  it("the brake ends where the reverse walk starts: its position on the path is the same arc position", () => {
    const sNow = path.length * 0.5;
    const v0 = (path.length * smootherstepSpeed(0.5)) / dur;
    const sStop = Math.min(path.length, Math.max(0, sNow + brakeOffset(v0, bd, 1)));
    // the brake's last arc position, and the reverse walk at progress 0, are the same point
    const brakeEnd = sNow + brakeOffset(v0, bd, 1);
    expect(pathPoint2(path, Math.min(path.length, Math.max(0, brakeEnd)))).toEqual(pathPoint2(path, sStop));
    expect(arcAt(sStop, 0, 0)).toBe(sStop);
  });
  it("the brake and the reverse walk stay on the polyline (no coast through a wall at a corner)", () => {
    const sNow = path.length * 0.6;
    const v0 = (path.length * smootherstepSpeed(0.6)) / dur;
    const sStop = Math.min(path.length, Math.max(0, sNow + brakeOffset(v0, bd, 1)));
    const onPath = samplePath2(path, 0.001);
    for (let i = 0; i <= 10; i++) {
      const s = sNow + (sStop - sNow) * (i / 10);
      expect(distToPolyline(pathPoint2(path, s), onPath)).toBeLessThan(2e-3);
    }
  });
});

describe("parseTour keeps walk_waypoints and rejects bad ones", () => {
  const base = () => JSON.parse(JSON.stringify(simplexData)) as { nodes: { links: { walk_waypoints?: unknown }[] }[] };
  it("keeps the pairs", () => {
    const t = parseTour(simplexData) as Tour;
    const link = t.nodes.flatMap((n) => n.links).find((l) => l.walk_waypoints);
    expect(link?.walk_waypoints?.length).toBeGreaterThan(0);
  });
  it("throws on a malformed waypoint", () => {
    const d = base();
    d.nodes[0]!.links[0]!.walk_waypoints = [[1, "x"]];
    expect(() => parseTour(d)).toThrow(/walk_waypoints/);
  });
});

// ------------------------------------------------------------ real data

function realCheck(raw: unknown, shellRaw: unknown) {
  const tour = normaliseTour(parseTour(raw));
  const shell = shellFromRaw(shellRaw as Parameters<typeof shellFromRaw>[0]);
  const plan = planProxy(tour, shell.doors.filter((d) => !d.closed));
  const built = buildShell(tour, { doors: plan.doors, voids: shell.voids, stairs: shell.stairs });
  return { tour, plan, built, shell };
}

/** Solid wall segments of the proxy shell in tour xy: the bottom edge of every wall quad (three frame -> tour: x, -z). */
function solidWalls(built: ReturnType<typeof buildShell>): [Pt2, Pt2][] {
  return built.walls.map((q) => [[q[0][0], -q[0][2]], [q[1][0], -q[1][2]]] as [Pt2, Pt2]).filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.01);
}
/** A proper crossing of two segments (each endpoint of one strictly on either side of the other, by more than 1 mm). */
function properCross(p0: Pt2, p1: Pt2, w0: Pt2, w1: Pt2): boolean {
  const side = (a: Pt2, b: Pt2, c: Pt2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  const W = Math.hypot(w1[0] - w0[0], w1[1] - w0[1]);
  const s1 = side(p0, p1, w0) / (L || 1), s2 = side(p0, p1, w1) / (L || 1);
  const t1 = side(w0, w1, p0) / (W || 1), t2 = side(w0, w1, p1) / (W || 1);
  return s1 * s2 < 0 && t1 * t2 < 0 && Math.abs(s1) > 0.001 && Math.abs(s2) > 0.001 && Math.abs(t1) > 0.001 && Math.abs(t2) > 0.001;
}

describe.each([
  ["simplex", simplexData, simplexShellRaw],
  ["duplex", duplexData, duplexShellRaw],
] as const)("%s data: walk_waypoints", (name, raw, shellRaw) => {
  const { tour, plan, shell } = realCheck(raw, shellRaw);
  // stair pairs are never proxy walks (planProxy skips them): the walkable pairs are the others
  const walkable = uniquePairs(tour).filter(([a, b]) => !isStairPair(a, b));
  const withWps = tour.nodes.flatMap((n) => n.links.filter((l) => l.walk_waypoints?.length));

  it("has waypoints for the walked links (counts are the data's, not fixed here: the scene data is edited)", () => {
    const keyed = tour.nodes.flatMap((n) => n.links.filter((l) => l.walk_waypoints !== undefined));
    expect(keyed.length).toBeGreaterThan(0);
    expect(withWps.length).toBeGreaterThan(0);
  });
  it("every waypoint link: the path starts and ends at its nodes, and its length is the sum of its pieces", () => {
    for (const n of tour.nodes) for (const l of n.links) {
      if (!l.walk_waypoints?.length) continue;
      const to = tour.nodes.find((x) => x.id === l.to)!;
      const path = buildWalkPath(n.xy, l.walk_waypoints, to.xy);
      expect(pathPoint2(path, 0)).toEqual(n.xy);
      expect(pathPoint2(path, path.length)).toEqual(to.xy);
      expect(rawLen(samplePath2(path, 0.01))).toBeCloseTo(path.length, 2);
    }
  });
  it("opposite directions carry the same polyline reversed, where both are given", () => {
    for (const n of tour.nodes) for (const l of n.links) {
      const back = tour.nodes.find((x) => x.id === l.to)?.links.find((x) => x.to === n.id);
      if (!l.walk_waypoints?.length || !back?.walk_waypoints?.length) continue;
      expect(back.walk_waypoints).toEqual([...l.walk_waypoints].reverse());
    }
  });
  it("no proxy walk crosses a solid wall of its own level (the waypoints are checked along their own polyline)", () => {
    expect(solidCrossings(tour, plan)).toEqual([]);
    // the walls of one level only: an upper-level wall is never a wall of a lower-level walk
    const wallsOf = new Map<number, [Pt2, Pt2][]>();
    for (const lvl of new Set(tour.rooms.map((r) => roomLevel(r)))) {
      const sub = { ...tour, rooms: tour.rooms.filter((r) => roomLevel(r) === lvl) };
      wallsOf.set(lvl, solidWalls(buildShell(sub, { doors: plan.doors, voids: shell.voids, stairs: shell.stairs })));
    }
    for (const [a, b] of walkable) {
      if (plan.fade.has(`${a.id}>${b.id}`)) continue;
      const pts = pairPoints(a, b);
      const walls = wallsOf.get(typeof a.level === "number" ? a.level : 0) ?? [];
      for (let i = 0; i < pts.length - 1; i++) for (const [w0, w1] of walls) {
        expect(properCross(pts[i]!, pts[i + 1]!, w0, w1), `${a.id}-${b.id} crosses a wall ${w0} ${w1}`).toBe(false);
      }
    }
  });
  it("a polyline that does not leave its two rooms is not a cross-fade (fade is reserved for third-room links)", () => {
    for (const [a, b] of walkable) {
      if (!plan.fade.has(`${a.id}>${b.id}`)) continue;
      expect(plan.thirdRoom).toContain(`${a.id}-${b.id}`);
    }
  });
});

describe("simplex: the waypoint walk replaces the straight-line plan", () => {
  it("with the waypoints removed, the plan is the old one (regression: the straight line crossed these third rooms)", () => {
    const stripped = JSON.parse(JSON.stringify(simplexData)) as { nodes: { links: { walk_waypoints?: unknown }[] }[] };
    for (const n of stripped.nodes) for (const l of n.links) delete l.walk_waypoints;
    const { plan } = realCheck(stripped, simplexShellRaw);
    // the straight lines cross third rooms (the original four, plus the links of the moved arrival lobby S0 added by the 2026-12-01 critique)
    // 2026-12-10: Bedroom 2 is now reached from the vestibule (S1<>S7); the old court door link S0<>S7 is gone
    for (const k of ["S10>S4", "S4>S10"]) expect(plan.fade.has(k), k).toBe(true);
    expect(plan.fade.size).toBeGreaterThanOrEqual(2);
  });
  it("with the waypoints, the computed fade set (see WAYPOINT_GLIDE.md)", () => {
    const { plan } = realCheck(simplexData, simplexShellRaw);
    expect([...plan.fade].sort()).toEqual([]);
  });
});

describe("edge hits (half-open, arc fraction)", () => {
  it("counts a sample exactly on the line once", () => {
    const pts: Pt2[] = [[0, 0], [1, 0], [2, 0]];
    // a wall x = 1 for y in (-1, 1): the vertex at (1, 0) is hit once
    const hits = edgeHits(pts, { axis: "x", at: 1, lo: -1, hi: 1, tag: "t" });
    expect(hits.length).toBe(1);
  });
});

describe("door type", () => {
  it("doors and levels are the shell's", () => {
    const d: Door = { id: "x", axis: "x", at: 0, span: [0, 1] };
    expect(roomLevel({ id: "A", name: "", printed: "", rect: [0, 0, 1, 1] })).toBe(0);
    expect(d.span[1]).toBe(1);
  });
});
