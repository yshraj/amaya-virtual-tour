import { describe, expect, it } from "vitest";
import {
  buildEdges, driveRate, easeSlope, journeySeconds, legsSeconds, lengthOf, secondsOf, shortestPath, turnBackIsShorter, type EdgeSpec,
  commandSpeed, cruiseSpeed, turnClip, flyClip, locClip, reverseClip, LOCATION, BLEND_SHARE,
} from "@/lib/hero/planner";
import { planTo, planToLocation, route, baseStop, type Step } from "@/lib/hero/orbit";
import { orbitStops, type Shot } from "@/lib/data/useAmaya";

const mk = (id: string, o: "landscape" | "portrait", stop: number | undefined, role: Shot["role"], pair: string | null): Shot =>
  ({ id, label: id, role, orientation: o, pair, render: "x", beauty: "final", stop, orbitSet: o === "landscape" ? "L" : "P" });
const g = (id: string, hub: number, o: "landscape" | "portrait" = "landscape"): Shot => ({ ...mk(id, o, undefined, "secondary", null), hub });
const sides: Shot[] = [
  mk("H1d", "landscape", 0, "hero", "PH2"), mk("PH2", "portrait", 0, "hero", "H1d"),
  mk("OL1", "landscape", 1, "orbit", "OP1"), mk("OP1", "portrait", 1, "orbit", "OL1"),
  mk("OL2", "landscape", 2, "orbit", "OP2"), mk("OP2", "portrait", 2, "orbit", "OL2"),
  mk("OL3", "landscape", 3, "orbit", "OP3"), mk("OP3", "portrait", 3, "orbit", "OL3"),
];
const gallery = [g("SGHWY", 3), g("BALC", 0), g("LOOKUP", 3), g("NBHD", 3), g("TOP", 0)];
const all = [...sides, ...gallery];
const L = orbitStops(all, "landscape");
const by = (id: string) => all.find((s) => s.id === id)!;

/** The planner before Phase 1: legs counted, shortest way round (kept here as the reference for parity). */
function legacyPlanTo(stops: Shot[], cur: Shot, target: Shot): Step[] {
  const set = cur.orbitSet, n = stops.length;
  if (!set || target.orbitSet !== set || cur.id === target.id || n < 2) return [];
  const a0 = baseStop(cur), goal = baseStop(target);
  if (a0 === undefined || goal === undefined) return [];
  let at: number = a0;
  const steps: Step[] = [];
  const stopAt = (k: number) => stops.find((s) => s.stop === k);
  if (cur.stop === undefined) { const h = stopAt(at); if (!h) return []; steps.push({ url: flyClip(set, cur.id, true), to: h.id }); }
  const r = route(n, at, goal);
  for (let i = 0; i < r.steps; i++) {
    const next: number = (at + r.dir + n) % n, s = stopAt(next);
    if (!s) return [];
    steps.push({ url: turnClip(set, at, r.dir, n), to: s.id }); at = next;
  }
  if (target.stop === undefined) steps.push({ url: flyClip(set, target.id), to: target.id });
  return steps;
}
const legacySeconds = (steps: Step[]) => (steps.length > 1 ? steps.reduce((s, x) => s + secondsOf(x.url), 0) / 1.25 : steps.reduce((s, x) => s + secondsOf(x.url), 0));

describe("clip graph", () => {
  const edges = buildEdges(all, "L", 4);
  it("has one ring edge per neighbouring pair of sides, with its perceptual length", () => {
    const ring = edges.filter((e) => e.ring);
    expect(ring.map((e) => [e.a, e.b])).toEqual([["H1d", "OL1"], ["OL1", "OL2"], ["OL2", "OL3"], ["OL3", "H1d"]]);
    expect(ring.map((e) => e.L)).toEqual([70, 110, 110, 70]);
    expect(ring[0]!.url).toBe("/media/orbit/L0_fwd.mp4");
    expect(ring[0]!.back).toBe("/media/orbit/L0_rev.mp4");
  });
  it("hangs each gallery view off its own hub side only, and each side off Location", () => {
    expect(edges.filter((e) => e.b === "NBHD" || e.a === "NBHD").map((e) => [e.a, e.b])).toEqual([["OL3", "NBHD"]]);
    expect(edges.filter((e) => e.b === LOCATION).map((e) => e.a)).toEqual(["H1d", "OL1", "OL2", "OL3"]);
    expect(edges.find((e) => e.a === "OL3" && e.b === "NBHD")!.url).toBe("/media/fly/L_NBHD_fwd.mp4");
    expect(edges.find((e) => e.a === "OL3" && e.b === "NBHD")!.back).toBe("/media/fly/L_NBHD_rev.mp4");
  });
  it("prices every clip in seconds from its frame count (24 fps) and reads lengths from the move table", () => {
    expect(secondsOf("/media/orbit/L1_fwd.mp4")).toBeCloseTo(62 / 24, 6);
    expect(secondsOf("/media/fly/L_TOP_fwd.mp4")).toBeCloseTo(72 / 24, 6);
    expect(lengthOf("/media/orbit/L2_rev.mp4")).toBe(110);
    expect(lengthOf("/media/fly/L_loc0_fwd.mp4")).toBeGreaterThan(300);
  });
  it("takes data-only edges: an unavailable one is ignored until it is rendered and listed", () => {
    const sky: EdgeSpec = { a: "TOP", b: LOCATION, url: "/media/fly/L_topsky_fwd.mp4", back: "/media/fly/L_topsky_rev.mp4", seconds: 2.8, L: 90, available: false };
    const withSky = buildEdges(all, "L", 4, [sky]);
    expect(withSky.some((e) => e.url.includes("topsky"))).toBe(false);
    const on = buildEdges(all, "L", 4, [{ ...sky, available: true }]);
    expect(shortestPath(on, "TOP", LOCATION).map((l) => l.url)).toEqual(["/media/fly/L_topsky_fwd.mp4"]);
    expect(shortestPath(withSky, "TOP", LOCATION).length).toBeGreaterThan(1);
  });
});

describe("shortest path, in seconds", () => {
  it("is one move between neighbours and one move out of a gallery view", () => {
    expect(shortestPath(buildEdges(all, "L", 4), "H1d", "OL1").map((l) => l.to)).toEqual(["OL1"]);
    expect(shortestPath(buildEdges(all, "L", 4), "H1d", "BALC").map((l) => l.url)).toEqual(["/media/fly/L_BALC_fwd.mp4"]);
  });
  it("prefers the cheaper seconds over fewer hops", () => {
    const e: EdgeSpec[] = [
      { a: "X", b: "Y", url: "xy", back: "yx", seconds: 10, L: 1 },
      { a: "X", b: "M", url: "xm", back: "mx", seconds: 2, L: 1 },
      { a: "M", b: "Y", url: "my", back: "ym", seconds: 2, L: 1 },
    ];
    expect(shortestPath(e, "X", "Y").map((l) => l.url)).toEqual(["xm", "my"]);
    expect(journeySeconds(e, "X", "Y")).toBe(4);
  });
  it("breaks equal-length routes the way round route() goes (forward)", () => {
    expect(shortestPath(buildEdges(all, "L", 4), "OL1", "NBHD").map((l) => l.to)).toEqual(["OL2", "OL3", "NBHD"]);
    expect(shortestPath(buildEdges(all, "L", 4), "OL3", "OL1").map((l) => l.to)).toEqual(["H1d", "OL1"]);
  });
  it("returns nothing when there is no way", () => {
    expect(shortestPath([], "A", "B")).toEqual([]);
    expect(planTo(L, by("H1d"), by("PH2"))).toEqual([]);
  });
  it("reproduces the legacy planner on every ordered pair of the nine image views and the map (parity)", () => {
    const views = [...L, ...gallery.filter((s) => s.orbitSet === "L")];
    let pairs = 0;
    for (const a of views) for (const b of views) {
      if (a.id === b.id) continue;
      expect(planTo(L, a, b), `${a.id} -> ${b.id}`).toEqual(legacyPlanTo(L, a, b));
      pairs++;
    }
    expect(pairs).toBe(72);
    // to the map: a gallery view goes back to its side first, then the pull-up from that side
    expect(planToLocation(L, by("NBHD")).map((s) => s.to)).toEqual(["OL3", LOCATION]);
    expect(planToLocation(L, by("H1d")).map((s) => s.url)).toEqual(["/media/fly/L_loc0_fwd.mp4"]);
  });
  it("never costs more seconds than the legacy route for any ordered pair (both computed from the same clip times)", () => {
    const views = [...L, ...gallery.filter((s) => s.orbitSet === "L")];
    for (const a of views) for (const b of views) {
      if (a.id === b.id) continue;
      const now = shortestPath(buildEdges([...L, a, b], "L", 4), a.id, b.id);
      expect(legsSeconds(now)).toBeLessThanOrEqual(legsSeconds(legacyPlanTo(L, a, b)) + 1e-9);
    }
  });
});

describe("reversal and retargeting, in seconds", () => {
  // a move from H1d to OL1 (2.58 s), mid-way: 1.0 s in
  const leg = secondsOf(turnClip("L", 0, 1));
  const carry = (goalFrom: number, goalTo: number) => {
    const e = buildEdges(all, "L", 4);
    return { goalFrom, goalTo, e };
  };
  it("turns back to a view it came from when that is nearer than going on", () => {
    const { e } = carry(0, 0);
    const fromOrigin = journeySeconds(e, "H1d", "H1d"), fromTarget = journeySeconds(e, "OL1", "H1d");
    expect(turnBackIsShorter({ elapsed: 1.0, remaining: leg - 1.0, brake: 0.35, fromOrigin, fromTarget })).toBe(true);
  });
  it("carries on when the new destination is ahead", () => {
    const e = buildEdges(all, "L", 4);
    const fromOrigin = journeySeconds(e, "H1d", "OL2"), fromTarget = journeySeconds(e, "OL1", "OL2");
    expect(turnBackIsShorter({ elapsed: 1.0, remaining: leg - 1.0, brake: 0.35, fromOrigin, fromTarget })).toBe(false);
  });
  it("never turns back for the same way on (a press the same way extends the move)", () => {
    const e = buildEdges(all, "L", 4);
    const fromOrigin = journeySeconds(e, "H1d", "OL2"), fromTarget = journeySeconds(e, "OL1", "OL2");
    for (const elapsed of [0.1, 1.0, 2.0, 2.5]) {
      expect(turnBackIsShorter({ elapsed, remaining: Math.max(0, leg - elapsed), brake: 0.35, fromOrigin, fromTarget })).toBe(false);
    }
  });
  it("counts the braking time, so an almost finished move is not reversed for a near target", () => {
    expect(turnBackIsShorter({ elapsed: 2.5, remaining: 0.08, brake: 0.35, fromOrigin: 2.6, fromTarget: 2.6 })).toBe(false);
  });
  it("rapid clicks: the last request is the destination, planned from where the camera is heading", () => {
    const e = buildEdges(all, "L", 4);
    let heading = "H1d";
    for (const next of ["BALC", "NBHD", "LOOKUP"]) {
      heading = shortestPath(e, heading, next).at(-1)?.to ?? heading;
    }
    expect(heading).toBe("LOOKUP");
  });
});

describe("motion law (pure)", () => {
  it("the baked ease has unit slope area (it goes from 0 to 1 over the clip)", () => {
    let s = 0;
    const n = 20000;
    for (let i = 0; i < n; i++) s += easeSlope((i + 0.5) / n) / n;
    expect(s).toBeCloseTo(1, 3);
  });
  it("rate follows the commanded speed: v D / (L slope), clamped to 1/16 and the cap", () => {
    expect(driveRate({ v: 1.25 * 70 / 2.6, L: 70, D: 2.6, u: 0.5, cap: 16 })).toBeCloseTo(1.25 / 3, 6);
    expect(driveRate({ v: 1.25 * 70 / 2.6, L: 70, D: 2.6, u: 0.001, cap: 1 })).toBe(1);
    expect(driveRate({ v: 1, L: 70, D: 2.6, u: 0.999, cap: 16 })).toBe(16);
    expect(driveRate({ v: 0, L: 70, D: 2.6, u: 0.5, cap: 16 })).toBe(1 / 16);
  });
  it("a commanded speed blends from the speed carried in to the cruise speed over the start of a leg, then holds", () => {
    expect(commandSpeed(2, 4, 0)).toBe(2);
    expect(commandSpeed(2, 4, BLEND_SHARE / 2)).toBeCloseTo(3, 9);
    expect(commandSpeed(2, 4, 0.5)).toBe(4);
    expect(commandSpeed(2, 4, 2)).toBe(4);
    expect(cruiseSpeed(70, 2.6, 1.25)).toBeCloseTo(70 * 1.25 / 2.6, 9);
  });
  /** Plays a chain of legs under the drive law (pure, no video): speed and position over time, sampled every dt seconds. */
  const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  function simulate(legs: { L: number; D: number; a: number; b: number; cap: number; tail: number }[], dt = 1 / 1200) {
    const samples: { t: number; s: number; leg: number }[] = [];
    let t = 0;
    for (let k = 0; k < legs.length; k++) {
      const d = legs[k]!;
      let m = 0;
      while (m < d.D - 1e-9 && t < 60) {
        const u = m / d.D;
        const before = d.L * ease(u);
        const r = driveRate({ v: commandSpeed(d.a, d.b, u), L: d.L, D: d.D, u, cap: u < 0.5 ? d.cap : d.tail });
        m = Math.min(d.D, m + r * dt);
        t += dt;
        samples.push({ t, s: (d.L * ease(m / d.D) - before) / dt, leg: k });
      }
    }
    return samples;
  }
  /** Longest stretch, between the first and last moment at half cruise, in which the camera is slower than half cruise. */
  const longestDip = (s: number[], half: number, dt: number) => {
    const first = s.findIndex((x) => x >= half), last = s.length - 1 - [...s].reverse().findIndex((x) => x >= half);
    let run = 0, worst = 0;
    for (let i = first; i <= last; i++) { if (s[i]! < half) run += dt; else run = 0; worst = Math.max(worst, run); }
    return worst;
  };
  it("a chain of legs runs with no rest at the junction: speed stays near cruise through the view it passes", () => {
    const p = shortestPath(buildEdges(all, "L", 4), "H1d", "OL2");  // two ring legs: 70 then 110 degrees
    expect(p.length).toBe(2);
    const c = [0, 1].map((k) => cruiseSpeed(p[k]!.L, secondsOf(p[k]!.url), 1.25));
    const legs = p.map((x, k) => ({ L: x.L, D: secondsOf(x.url), a: k === 0 ? c[0]! : c[0]!, b: c[k]!, cap: k === 0 ? 1 : 16, tail: k === 1 ? 1 : 16 }));
    const samples = simulate(legs);
    const dt = 1 / 1200;
    expect(longestDip(samples.map((x) => x.s), 0.5 * c[0]!, dt)).toBeLessThan(0.05);
  });
  it("the first leg of a chain starts from rest and the last comes to rest", () => {
    const legs = [
      { L: 70, D: 2.6, a: 1.3, b: 1.3, cap: 1, tail: 16 },
      { L: 110, D: 2.6, a: 1.3, b: 1.3, cap: 16, tail: 1 },
    ];
    const samples = simulate(legs);
    expect(samples[0]!.s).toBeLessThan(2);
    expect(samples.at(-1)!.s).toBeLessThan(5);
  });
});
