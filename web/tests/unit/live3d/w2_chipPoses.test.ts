import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { WALK_R, buildGrid, buildWorld, clearance, findPath, type Nav, type Pt } from "../../../src/lib/live3d/collision";
import { DOORS, openHull, type DoorDef } from "../../../src/lib/live3d/doors";
import { CHIP_POSES, CHIP_UNCHANGED, chipVia, composeRoute, routeClearance, validatePose, type ChipPose } from "../../../src/lib/live3d/chipPoses";

const nav = JSON.parse(fs.readFileSync("public/live3d/nav.json", "utf8")) as Nav;
const w = buildWorld(nav), g = buildGrid(w);
const node = (id: string) => nav.nodes.find((n) => n.id === id)!.xy;

describe("W2 chip end poses", () => {
  it("every settled pose passes the validator (waivers listed with reasons)", () => {
    for (const p of Object.values(CHIP_POSES)) { const c = validatePose(nav, p, undefined, w); expect(c.issues, p.node).toEqual([]); }
  });
  it("covers every chip room", () => {
    expect(Object.keys(CHIP_POSES).sort()).toEqual(["S0", "S1", "S10", "S3", "S4", "S5", "S6", "S7", "S8", "S9"]);
    expect(Object.keys(CHIP_UNCHANGED)).toEqual([]);
    for (const k of Object.keys(CHIP_UNCHANGED)) expect(CHIP_POSES[k]).toBeUndefined();
  });
  it("each pose is on free floor, at least 0.9 m from furniture except where waived, and every waiver is actually needed", () => {
    for (const p of Object.values(CHIP_POSES)) {
      const c = validatePose(nav, p, undefined, w); expect(c.metrics.clear, p.node).toBeGreaterThanOrEqual(WALK_R);
      expect(c.metrics.wall, p.node).toBeGreaterThanOrEqual(0.55); expect(c.metrics.face, p.node).toBeGreaterThanOrEqual(0.45);
      if (!p.waive) expect(c.metrics.tall, p.node).toBeGreaterThanOrEqual(0.9);
      for (const wv of p.waive ?? []) expect(c.waived.some((s) => s.includes(wv.why)), `${p.node} waiver '${wv.why}' unused`).toBe(true);
    }
  });
  it("no pose looks at a black TV that is not hidden (Bedroom 1 and 3, Living)", () => {
    for (const id of ["S3", "S9", "S10"]) expect(validatePose(nav, CHIP_POSES[id]!, undefined, w).metrics.tvAngle, id).toBeGreaterThanOrEqual(55);
  });
  it("the validator rejects the old Bedroom 1 and Living nodes (the black wedge, the side-table crowding)", () => {
    const old = (node_: string, yaw: number, rooms: string[]): ChipPose => ({ node: node_, label: "old", x: node(node_)[0], y: node(node_)[1], yaw, rooms, note: "" });
    const b1 = validatePose(nav, old("S9", -10, ["bedroom-1"]), undefined, w);
    expect(b1.ok).toBe(false); expect(b1.metrics.wall).toBeLessThan(0.6);           // 0.46 m from the south wall
    expect(b1.metrics.tvAngle).toBeLessThan(55);                                     // TV unit in frame, to the right
    const lv = validatePose(nav, old("S3", 0, ["living-dining"]), undefined, w);
    expect(lv.ok).toBe(false); expect(lv.metrics.tall).toBeLessThan(0.9);
  });
  it("the validator rejects a pose inside furniture and one outside its room", () => {
    const inside = validatePose(nav, { node: "x", label: "x", x: 2.0, y: 5.4, yaw: 0, rooms: ["living-dining"], note: "" }, undefined, w);   // on the dining table
    expect(inside.ok).toBe(false);
    const out = validatePose(nav, { ...CHIP_POSES.S5!, rooms: ["bedroom-1"] }, undefined, w); expect(out.ok).toBe(false);
  });
});

describe("A1 corrected-geometry poses (S0, S1, S7)", () => {
  it("S0 needs no waiver and faces the main door; the lift hand-off pose (-4.3, 9.5) looks at the same door", () => {
    const p = CHIP_POSES.S0!, c = validatePose(nav, p, undefined, w);
    expect(p.waive).toBeUndefined(); expect(c.issues).toEqual([]); expect(c.metrics.tall).toBeGreaterThanOrEqual(0.9);
    const door = [-2.65, 4.2], bearing = (x: number, y: number) => (Math.atan2(-(door[0]! - x), door[1]! - y) * 180) / Math.PI;
    expect(Math.abs(p.yaw - bearing(p.x, p.y))).toBeLessThan(12);                  // the pose faces the door ...
    expect(Math.abs(bearing(-4.3, 9.5) - bearing(p.x, p.y))).toBeLessThan(15);       // ... as the hand-off does (it aims at the door's court-side stand point)
  });
  it("S1 stands between the shoe cabinet and the console with the only waiver (tall 0.70), and (2026-12-10) looks east into the home, not at the closed Bedroom 2 door", () => {
    const p = CHIP_POSES.S1!, c = validatePose(nav, p, undefined, w);
    expect(c.issues).toEqual([]); expect(p.waive!.map((q) => q.rule)).toEqual(["tall"]); expect(c.metrics.tall).toBeGreaterThanOrEqual(0.7);
    expect(c.waived.length).toBe(1); expect(c.metrics.face).toBeGreaterThanOrEqual(0.45);
    expect(p.yaw).toBe(-90);
  });
  it("S7 faces away from the black TV, with no waiver", () => {
    const p = CHIP_POSES.S7!, c = validatePose(nav, p, undefined, w);
    expect(p.waive).toBeUndefined(); expect(c.issues).toEqual([]); expect(c.metrics.tvAngle).toBeGreaterThan(100);
  });
  it("the corrected door defs match the staged nav.json hulls (hinge, length, open pose)", () => {
    const hull = (id: string) => nav.obstacles.find((o) => o.n === id)!.hull, box = (h: number[][]) => ({ x0: Math.min(...h.map((q) => q[0]!)), x1: Math.max(...h.map((q) => q[0]!)), y0: Math.min(...h.map((q) => q[1]!)), y1: Math.max(...h.map((q) => q[1]!)) });
    const e = box(hull("door_entry")), b = box(hull("door_bed2")), de = DOORS.find((q) => q.id === "door_entry")!, db = DOORS.find((q) => q.id === "door_bed2")!;
    expect(de.open).toBe(90); expect(e.x0).toBeCloseTo(-2.70, 2); expect(e.x1).toBeCloseTo(-2.70 + de.len, 1); expect(e.y0).toBeGreaterThan(4.8);   // leaf east of the hinge, against the north wall
    expect(db.open).toBe(-90); expect(db.hinge).toEqual([-2.70, 3.58]); expect(b.x1).toBeCloseTo(-2.70, 2); expect(b.x0).toBeCloseTo(-2.70 - db.len, 1);   // leaf west of the hinge, into the bay
    for (const d of DOORS) expect(openHull(nav, d.id), d.id).not.toBeNull();
    expect(DOORS.map((d) => d.id)).not.toContain("door_powder");
    const mid = (d: DoorDef) => [(d.sides[0][0] + d.sides[1][0]) / 2, (d.sides[0][1] + d.sides[1][1]) / 2];
    expect(Math.hypot(mid(de)[0]! - mid(db)[0]!, mid(de)[1]! - mid(db)[1]!)).toBeGreaterThan(1.0);   // doorNear can tell them apart (was 0.5 m)
  });
});

describe("W2 Living to Bedroom 1 route", () => {
  const pose = CHIP_POSES.S9!, plan = (a: Pt, b: Pt) => findPath(g, a, b);
  it("every Living-side start composes a route from waypoints to the Bedroom 1 pose", () => {
    for (const from of ["S2", "S3", "S4", "S5", "S6", "S10", "S1"]) {
      const via = chipVia(from, "S9"); expect(via, from).not.toBeNull();
      const r = composeRoute(plan, node(from), via!, [pose.x, pose.y]); expect(r, from).not.toBeNull();
      for (const p of r!) expect(clearance(w, p[0], p[1]), `${from} ${p}`).toBeGreaterThanOrEqual(WALK_R - 0.03);
      const end = r![r!.length - 1]!; expect(Math.hypot(end[0] - pose.x, end[1] - pose.y)).toBeLessThan(0.3);
    }
  });
  it("it keeps 0.6 m or more from the slat wall and TV (the old line from S2 ran 0.46 m) and keeps off the Bedroom 1 TV unit (old 0.28 m)", () => {
    for (const from of ["S2", "S3", "S4"]) {
      const r = composeRoute(plan, node(from), chipVia(from, "S9")!, [pose.x, pose.y])!, direct = plan(node(from), node("S9"))!;
      expect(routeClearance(w, r, /^(flute|tv$)/), from).toBeGreaterThanOrEqual(0.6);
      expect(routeClearance(w, r, /^b1_tv/), from).toBeGreaterThanOrEqual(0.5);
      expect(routeClearance(w, r, /^b1_tv/), from).toBeGreaterThan(routeClearance(w, direct, /^b1_tv/) + 0.2);
    }
    expect(routeClearance(w, plan(node("S2"), node("S9"))!, /^(flute|tv$)/)).toBeLessThan(0.5);   // documents the old figure
  });
  it("no waypoints for other targets, for Bedroom 1 itself, or from the blocked rooms", () => {
    expect(chipVia("S3", "S5")).toBeNull(); expect(chipVia("S9", "S9")).toBeNull(); expect(chipVia("S7", "S9")).toBeNull(); expect(chipVia("S0", "S9")).toBeNull();
  });
});
