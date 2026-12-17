import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { buildEdges, LOCATION, shortestPath, specExtraEdges, type EdgeSpec } from "@/lib/hero/planner";
import { planToLocation } from "@/lib/hero/orbit";
import { orbitStops, type Shot } from "@/lib/data/useAmaya";

/*
 * TOP <-> sky (C-2, docs/amaya-interior-rethink/09, Phase 1b): one vertical clip joins TOP and Location. These tests pin the planner data
 * and the parity of every other journey. The shipped edges stay available: false until their clips are rendered; the tests that need the
 * edge switch it on in a copy, and one test checks that a clip marked available has its file on disk.
 */

const mk = (id: string, o: "landscape" | "portrait", stop: number | undefined, role: Shot["role"], pair: string | null): Shot =>
  ({ id, label: id, role, orientation: o, pair, render: "x", beauty: "final", stop, orbitSet: o === "landscape" ? "L" : "P" });
const g = (id: string, hub: number, o: "landscape" | "portrait" = "landscape"): Shot => ({ ...mk(id, o, undefined, "secondary", null), hub });
const sidesL: Shot[] = [mk("H1d", "landscape", 0, "hero", "PH2"), mk("OL1", "landscape", 1, "orbit", "OP1"), mk("OL2", "landscape", 2, "orbit", "OP2"), mk("OL3", "landscape", 3, "orbit", "OP3")];
const sidesP: Shot[] = [mk("PH2", "portrait", 0, "hero", "H1d"), mk("OP1", "portrait", 1, "orbit", "OL1"), mk("OP2", "portrait", 2, "orbit", "OL2"), mk("OP3", "portrait", 3, "orbit", "OL3")];
const galleryL = [g("SGHWY", 3), g("BALC", 0), g("LOOKUP", 3), g("NBHD", 3), g("TOP", 0)];
const galleryP = [g("TOP_P", 0, "portrait")];
const allL = [...sidesL, ...galleryL];
const allP = [...sidesP, ...galleryP];
const stopsL = orbitStops(allL, "landscape");
const stopsP = orbitStops(allP, "portrait");

const topskyEdges = (set: "L" | "P"): EdgeSpec[] => specExtraEdges(set, ["topsky"]);
const on = (set: "L" | "P"): EdgeSpec[] => topskyEdges(set).map((e) => ({ ...e, available: true }));
const pairsOf = (ids: string[]) => ids.flatMap((a) => ids.filter((b) => b !== a).map((b) => [a, b] as const));
const table = (edges: EdgeSpec[], ids: string[]) =>
  Object.fromEntries(pairsOf(ids).map(([a, b]) => [`${a}>${b}`, shortestPath(edges, a, b).map((l) => l.url).join("|")]));

describe("TOP <-> sky: shipped data", () => {
  it("has one edge per orientation set, TOP (or TOP_P) to Location, with the clip names and the 67-frame length", () => {
    expect([...topskyEdges("L"), ...topskyEdges("P")].map((e) => [e.set, e.a, e.b, e.url, e.back])).toEqual([
      ["L", "TOP", LOCATION, "/media/fly/L_topsky_fwd.mp4", "/media/fly/L_topsky_rev.mp4"],
      ["P", "TOP_P", LOCATION, "/media/fly/P_topsky_fwd.mp4", "/media/fly/P_topsky_rev.mp4"],
    ]);
    for (const e of [...topskyEdges("L"), ...topskyEdges("P")]) {
      expect(e.seconds).toBeCloseTo(67 / 24, 9);
      expect(e.L).toBeGreaterThan(100);
    }
  });
  it("a clip marked available has its file in web/public (no edge points at a missing clip)", () => {
    for (const e of [...topskyEdges("L"), ...topskyEdges("P")]) {
      if (e.available === false) continue;
      for (const u of [e.url, e.back]) expect(existsSync(join(process.cwd(), "public", u)), u).toBe(true);
    }
  });
});

describe("TOP <-> sky: planner", () => {
  it("TOP -> Location is one climb, and Location -> TOP is the reverse", () => {
    const p = shortestPath(buildEdges(allL, "L", 4, on("L")), "TOP", LOCATION);
    expect(p.map((l) => l.url)).toEqual(["/media/fly/L_topsky_fwd.mp4"]);
    expect(p[0]!.seconds).toBeCloseTo(67 / 24, 9);
    expect(shortestPath(buildEdges(allL, "L", 4, on("L")), LOCATION, "TOP").map((l) => l.url)).toEqual(["/media/fly/L_topsky_rev.mp4"]);
  });
  it("the same holds for the portrait set", () => {
    expect(shortestPath(buildEdges(allP, "P", 4, on("P")), "TOP_P", LOCATION).map((l) => l.url)).toEqual(["/media/fly/P_topsky_fwd.mp4"]);
  });
  it("the edge is only in its own set's graph", () => {
    expect(buildEdges(allL, "L", 4, on("P")).some((e) => e.url.includes("_topsky"))).toBe(false);
    expect(buildEdges(allP, "P", 4, on("L")).some((e) => e.url.includes("_topsky"))).toBe(false);
  });
  it("Location is never a stop on the way: no journey climbs to the map and comes back down", () => {
    const ids = [...stopsL.map((s) => s.id), "SGHWY", "BALC", "LOOKUP", "NBHD", "TOP", LOCATION];
    const edges = buildEdges(allL, "L", 4, on("L"));
    for (const [a, b] of pairsOf(ids)) {
      const legs = shortestPath(edges, a, b);
      if (b !== LOCATION) expect(legs.some((l) => l.to === LOCATION), `${a}>${b}`).toBe(false);
    }
  });
  it("every other ordered pair of both sets keeps its journey (only TOP <-> Location changes)", () => {
    const idsL = ["H1d", "OL1", "OL2", "OL3", "SGHWY", "BALC", "LOOKUP", "NBHD", "TOP", LOCATION];
    const idsP = ["PH2", "OP1", "OP2", "OP3", "TOP_P", LOCATION];
    for (const [set, all, ids] of [["L", allL, idsL], ["P", allP, idsP]] as const) {
      const before = table(buildEdges(all, set, 4), ids);
      const after = table(buildEdges(all, set, 4, on(set)), ids);
      const top = set === "L" ? "TOP" : "TOP_P";
      const changed = Object.keys(before).filter((k) => before[k] !== after[k]);
      expect(changed).toContain(`${top}>${LOCATION}`);
      expect(changed).toContain(`${LOCATION}>${top}`);
      expect(changed.filter((k) => k !== `${top}>${LOCATION}` && k !== `${LOCATION}>${top}`)).toEqual([]);
    }
  });
  it("planToLocation from TOP takes the climb once the edge is on (orbit.ts passes no extra edges: the climb stays off in the app)", () => {
    const shown = [...topskyEdges("L"), ...topskyEdges("P")].some((e) => e.available !== false);
    const steps = planToLocation(stopsL, allL.find((s) => s.id === "TOP")!);
    if (shown) expect(steps.map((s) => s.url)).toEqual(["/media/fly/L_topsky_fwd.mp4"]);
    else expect(steps.length).toBeGreaterThan(1);
  });
});
