import { describe, expect, it } from "vitest";
import { ViewGraph, type ViewsManifest } from "../../../src/live/views/plan";

/** The shipped tower shape (2026-12-02): each tower's approach (30 frames) joins the ring at its own foot (30 for all three),
 *  its push/rise (74 frames) hangs off approach frame 29 (the tower view), and floors sit on the push/rise. */
const f = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}/${i}.jpg`);
const floorIndex = (n: number) => 15 + 2 * (n - 1); // floor n at push/rise frame 15, 17, ... 73
function manifest(): ViewsManifest {
  const strips: ViewsManifest["strips"] = [{ id: "ring", kind: "ring", frames: f("r", 360), weights: Array(360).fill(1) }];
  const views: ViewsManifest["views"] = [
    { id: "HERO", label: "Front", strip: "ring", index: 30, still: "H.webp" },
    { id: "E", label: "Highway", strip: "ring", index: 0, still: "E.webp" },
    { id: "W", label: "West", strip: "ring", index: 180, still: "W.webp" },
  ];
  for (const x of ["a", "b", "c"]) {
    const X = x.toUpperCase();
    strips.push({ id: `ap_${x}`, kind: "approach", fromRing: 30, frames: f(`a${x}`, 30), weights: Array(29).fill(2) });
    strips.push({ id: `pr_${x}`, kind: "facade", attach: { strip: `ap_${x}`, at: 29, myIndex: 0 }, frames: f(`p${x}`, 74), weights: Array(73).fill(1) });
    views.push({ id: `TV_${X}`, label: `Tower ${X}`, strip: `ap_${x}`, index: 29 });
    for (let n = 1; n <= 30; n++) views.push({ id: `FLOOR_${X}_${n}`, label: `Floor ${n}`, strip: `pr_${x}`, index: floorIndex(n) });
  }
  return { schema: "amaya.views/1", frameSize: [1920, 1080], strips, views };
}
const g = new ViewGraph(manifest());
const at = (v: string) => { const d = g.views.get(v)!; return { strip: d.strip, x: d.index }; };

describe("tower strips", () => {
  it("Front -> Tower B rides the approach only (it joins the ring at 30)", () => {
    expect(g.plan(at("HERO"), "TV_B").legs.map((l) => l.strip)).toEqual(["ap_b"]);
  });
  it("East -> Tower A rides the ring to 30, then the approach", () => {
    expect(g.plan(at("E"), "TV_A").legs.map((l) => l.strip)).toEqual(["ring", "ap_a"]);
  });
  it("Tower C -> Floor 15 goes straight onto its push/rise", () => {
    expect(g.plan(at("TV_C"), "FLOOR_C_15").legs.map((l) => l.strip)).toEqual(["pr_c"]);
  });
  it("Floor 15 -> Floor 24 slides along the push/rise (one leg, no detour)", () => {
    const m = g.plan(at("FLOOR_B_15"), "FLOOR_B_24");
    expect(m.legs.map((l) => l.strip)).toEqual(["pr_b"]);
    expect(m.detour).toBe(false);
  });
  it("Floor 24 of Tower A -> East backs out down the push/rise and the approach, then the ring", () => {
    const m = g.plan(at("FLOOR_A_24"), "E");
    expect(m.legs.map((l) => l.strip)).toEqual(["pr_a", "ap_a", "ring"]);
  });
  it("Tower A -> Tower B goes back out of A's approach and in along B's, through the ring foot (30)", () => {
    expect(g.plan(at("TV_A"), "TV_B").legs.map((l) => l.strip)).toEqual(["ap_a", "ap_b"]);
  });
  it("every tower and every floor is reachable from every other view", () => {
    const all = [...g.views.keys()];
    for (const a of all) for (const b of all) if (a !== b) expect(() => g.plan(at(a), b), `${a}->${b}`).not.toThrow();
  });
  it("a place reached by two strips is one place", () => {
    expect(g.viewAt({ strip: "pr_a", x: 0 })?.id).toBe("TV_A");
    expect(g.viewAt({ strip: "ap_a", x: 29 })?.id).toBe("TV_A");
    expect(g.viewAt({ strip: "pr_a", x: 15 })?.id).toBe("FLOOR_A_1");
    expect(g.viewAt({ strip: "ap_c", x: 0 })?.id).toBe("HERO"); // the foot of every approach is ring 30: the Front view
  });
});
