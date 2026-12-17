import { describe, expect, it } from "vitest";
import { buildIndex, type RawRegister } from "@/lib/data/register";
import { BANDS, countLabel, filterHomes, filtersActive, inBand, matchCounts, matches, NO_FILTERS, openableCount } from "@/lib/data/finder";
import { isSelectable } from "@/lib/data/rules";
import fs from "node:fs";
import path from "node:path";

const raw = JSON.parse(fs.readFileSync(path.join(__dirname, "../../public/data/amaya_units.json"), "utf8")) as RawRegister;
const idx = buildIndex(raw);

describe("find a home filters", () => {
  it("lists all 330 homes, openable ones first, then tower by tower, highest floor first", () => {
    const all = filterHomes(idx.units, NO_FILTERS);
    expect(all).toHaveLength(330);
    const firstPending = all.findIndex((u) => !isSelectable(u));
    expect(firstPending).toBeGreaterThan(0);
    expect(all.slice(firstPending).every((u) => !isSelectable(u))).toBe(true);   // no openable home after a pending one
    expect(all[0]!.tower).toBe("A");
    const a = all.slice(0, firstPending).filter((u) => u.tower === "A").map((u) => u.primaryLevel);
    expect([...a].sort((x, y) => y - x)).toEqual(a);
  });
  it("filters by tower and by type", () => {
    expect(filterHomes(idx.units, { ...NO_FILTERS, tower: "B" })).toHaveLength(110);
    expect(filterHomes(idx.units, { ...NO_FILTERS, type: "DUPLEX" })).toHaveLength(24);
    expect(filterHomes(idx.units, { ...NO_FILTERS, type: "SKYVILLA", tower: "C" })).toHaveLength(2);
  });
  it("floor bands cover a duplex on either of its levels", () => {
    const duplex = idx.unitById.get("A-1601")!;      // floors 16-17
    expect(inBand(duplex, "mid")).toBe(true);
    expect(inBand(duplex, "low")).toBe(false);
    const straddle = { ...duplex, levels: [10, 11] };  // a home across the 10/11 boundary matches both bands
    expect(inBand(straddle, "low") && inBand(straddle, "mid")).toBe(true);
    expect(BANDS.high).toEqual([21, 30]);
  });
  it("the three bands together never lose a home", () => {
    const n = (band: "low" | "mid" | "high") => filterHomes(idx.units, { ...NO_FILTERS, band }).length;
    expect(n("low") + n("mid") + n("high")).toBeGreaterThanOrEqual(330);
    expect(n("low")).toBeGreaterThan(0);
  });
  it("counts and marks the homes still being confirmed", () => {
    const duplexes = filterHomes(idx.units, { ...NO_FILTERS, type: "DUPLEX" });
    expect(openableCount(duplexes)).toBeLessThan(duplexes.length);   // floors 18-19 are excluded in the register
    expect(countLabel(1)).toBe("1 home");
    expect(countLabel(12)).toBe("12 homes");
  });
});

// Sprint 1 (C): the facing filter and the per-tower counts the building shows
describe("facing filter and per-tower counts", () => {
  it("no filter is not active; any one filter is", () => {
    expect(filtersActive(NO_FILTERS)).toBe(false);
    expect(filtersActive({ ...NO_FILTERS, facing: "SE" })).toBe(true);
    expect(filtersActive({ ...NO_FILTERS, band: "mid" })).toBe(true);
  });
  it("a facing keeps only homes on that corner, and the four corners together cover every simplex home", () => {
    const se = filterHomes(idx.units, { ...NO_FILTERS, facing: "SE" });
    expect(se.length).toBeGreaterThan(0);
    expect(se.every((u) => u.corners.includes("SE"))).toBe(true);
    const simplex = idx.units.filter((u) => u.type === "3BHK");
    const byCorner = (["SE", "SW", "NW", "NE"] as const).map((c) => simplex.filter((u) => u.corners.includes(c)).length);
    expect(byCorner.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(simplex.length);
  });
  it("matches() and filterHomes() agree, and the tower counts add up to the list", () => {
    const f = { ...NO_FILTERS, facing: "SE" as const, band: "mid" as const };
    const list = filterHomes(idx.units, f), n = matchCounts(idx.units, f);
    expect(n.A + n.B + n.C).toBe(list.length);
    expect(list.every((u) => matches(u, f))).toBe(true);
    expect(idx.units.filter((u) => matches(u, f))).toHaveLength(list.length);
  });
  it("with no filter the counts are the towers' sizes (110 each)", () => {
    expect(matchCounts(idx.units, NO_FILTERS)).toEqual({ A: 110, B: 110, C: 110 });
  });
});

// S3 (discovery): "floor and above", the side facet, the summary sentence
import { filterWords, filtersKey, fromFloor, summaryLine } from "@/lib/data/finder";
import { homeLook } from "@/lib/data/bearing";

describe("floor and above (AC-C1)", () => {
  it("null is off; a home matches when any of its levels is at or above N", () => {
    const simplex = idx.unitById.get("A-1503")!, duplex = idx.unitById.get("A-1601")!;   // floor 15; floors 16-17
    expect(fromFloor(simplex, null)).toBe(true);
    expect(fromFloor(simplex, 15)).toBe(true);
    expect(fromFloor(simplex, 16)).toBe(false);
    expect(fromFloor(duplex, 17)).toBe(true);      // its upper level
    expect(fromFloor(duplex, 18)).toBe(false);
  });
  it("N from 1 to 30 gives counts that match a direct count of the register, fall as N rises, and N=1 is every home", () => {
    let prev = Infinity;
    for (let n = 1; n <= 30; n++) {
      const expected = idx.units.filter((u) => Math.max(...u.levels) >= n).length;
      const got = filterHomes(idx.units, { ...NO_FILTERS, minFloor: n }).length;
      expect(got).toBe(expected);
      expect(got).toBeLessThanOrEqual(prev); prev = got;
    }
    expect(filterHomes(idx.units, { ...NO_FILTERS, minFloor: 1 })).toHaveLength(330);
    expect(filterHomes(idx.units, { ...NO_FILTERS, minFloor: 30 }).every((u) => u.levels.includes(30))).toBe(true);
  });
});

describe("side facet (AC-C2)", () => {
  it("equals homeLook().side for all 330 homes, east for corners 01 and 04, west for 02 and 03", () => {
    const east = filterHomes(idx.units, { ...NO_FILTERS, side: "east" }), west = filterHomes(idx.units, { ...NO_FILTERS, side: "west" });
    expect(east.length + west.length).toBe(330);
    expect(east.every((u) => homeLook(u.corners).side === "east")).toBe(true);
    expect(west.every((u) => homeLook(u.corners).side === "west")).toBe(true);
    for (const u of idx.units) expect(matches(u, { ...NO_FILTERS, side: homeLook(u.corners).side })).toBe(true);
    for (const u of east.filter((x) => x.type === "3BHK")) expect(u.corners[0]).toMatch(/E/);
    for (const u of west.filter((x) => x.type === "3BHK")) expect(u.corners[0]).toMatch(/W/);
  });
  it("the corner group still works on its own and inside a side", () => {
    expect(filterHomes(idx.units, { ...NO_FILTERS, facing: "SE" }).every((u) => u.corners.includes("SE"))).toBe(true);
    expect(filterHomes(idx.units, { ...NO_FILTERS, side: "west", facing: "SE" })).toHaveLength(0);
  });
});

describe("facets combine by AND (AC-C3)", () => {
  it("every facet together equals the intersection, the count equals the list, and the tower counts add up", () => {
    const f = { tower: "B" as const, type: "3BHK" as const, band: "mid" as const, facing: "all" as const, side: "east" as const, minFloor: 14 };
    const list = filterHomes(idx.units, f);
    const manual = idx.units.filter((u) => u.tower === "B" && u.type === "3BHK" && u.levels.some((l) => l >= 11 && l <= 20) && Math.max(...u.levels) >= 14 && homeLook(u.corners).side === "east");
    expect(list).toHaveLength(manual.length);
    expect(list.length).toBeGreaterThan(0);
    const n = matchCounts(idx.units, { ...f, tower: "all" });
    expect(n.A + n.B + n.C).toBe(filterHomes(idx.units, { ...f, tower: "all" }).length);
  });
  it("a band and a floor intersect: mid band with floor 25 and above is empty", () => {
    expect(filterHomes(idx.units, { ...NO_FILTERS, band: "mid", minFloor: 25 })).toHaveLength(0);
  });
  it("the excluded homes (floors 18 to 20) stay in the list, marked as not openable (AC-C6)", () => {
    const list = filterHomes(idx.units, { ...NO_FILTERS, minFloor: 18 });
    expect(list.filter((u) => !isSelectable(u))).toHaveLength(24);
  });
});

describe("summary sentence (AC-C4, AC-C5, AC-C8)", () => {
  it("names the active filters in a fixed order", () => {
    // P2 fix FAH-05: no trailing period for consistency with breakdown line below
    expect(summaryLine(330, NO_FILTERS)).toBe("330 homes");
    expect(summaryLine(14, { ...NO_FILTERS, tower: "B", minFloor: 12, side: "east" })).toBe("14 homes match: Tower B, floor 12 and above, east side.");
    expect(summaryLine(1, { ...NO_FILTERS, band: "high" })).toBe("1 home matches: floors 21–30.");
    expect(summaryLine(0, { ...NO_FILTERS, tower: "B", minFloor: 21, side: "west" })).toBe("No homes match: Tower B, floor 21 and above, west side.");
    expect(filterWords({ ...NO_FILTERS, band: "mid", minFloor: 12, facing: "NE" })).toEqual(["floors 11–20", "floor 12 and above", "north-east corner"]);
  });
  it("never claims a view", () => {
    for (const side of ["east", "west"] as const) expect(summaryLine(5, { ...NO_FILTERS, side })).not.toMatch(/view|unobstructed/i);
  });
  it("the key changes with every facet", () => {
    const keys = new Set([NO_FILTERS, { ...NO_FILTERS, side: "east" as const }, { ...NO_FILTERS, minFloor: 3 }, { ...NO_FILTERS, facing: "SE" as const }].map(filtersKey));
    expect(keys.size).toBe(4);
  });
});
