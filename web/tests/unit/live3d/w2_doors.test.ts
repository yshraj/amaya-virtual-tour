import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { FACE_STANDOFF, WALK_R, buildWorld, faceDistance, faceStandoff, rayHullDistance, type Nav, type Pt } from "../../../src/lib/live3d/collision";
import { DOORS, hullDistance, leafHull, leafSweepStep, openHull, planDoorUse, type DoorUseState } from "../../../src/lib/live3d/doors";

const nav = JSON.parse(fs.readFileSync("public/live3d/nav.json", "utf8")) as Nav;
const states = (open = 0): DoorUseState[] => DOORS.map((d) => ({ id: d.id, open, target: open, baked: openHull(nav, d.id) ?? [] }));
const bed1 = DOORS.find((d) => d.id === "door_bed1")!;
const emptyWorld = () => buildWorld({ eye_m: 1.5, rooms: [{ id: "r", rect: [-20, -20, 20, 20] }], nodes: [], aliases: {}, graph: [], obstacles: [] });
const worldWith = (obs: { n: string; z0: number; z1: number; hull: Pt[] }[]) => buildWorld({ eye_m: 1.5, rooms: [{ id: "r", rect: [-20, -20, 20, 20] }], nodes: [], aliases: {}, graph: [], obstacles: obs });
const box = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const south = Math.PI;   // forward = (-sin, cos): yaw pi faces south (-y)

describe("W2 planDoorUse: E and click answer at once", () => {
  it("opens the door in front of a walker who is in reach", () => {
    const r = planDoorUse(DOORS, states(0), -0.8, 3.3, south);
    expect(r).toMatchObject({ ok: true, reason: "opening", doorId: "door_bed1", target: 1 });
  });
  it("closes an open door", () => {
    const r = planDoorUse(DOORS, states(1), -0.8, 3.3, south);
    expect(r).toMatchObject({ ok: true, reason: "closing", doorId: "door_bed1", target: 0 });
  });
  it("refuses to close a door onto the walker standing in its doorway: blocked_by_walker, no half state", () => {
    const r = planDoorUse(DOORS, states(1), -0.8, 2.45, south, "door_bed1");
    expect(r.ok).toBe(false); expect(r.reason).toBe("blocked_by_walker"); expect(r.doorId).toBe("door_bed1"); expect(r.target).toBeUndefined();
  });
  it("too_far when named but out of reach, and when a door is within 4.5 m but not in front", () => {
    expect(planDoorUse(DOORS, states(0), 3, 3, south, "door_bed1")).toMatchObject({ ok: false, reason: "too_far", doorId: "door_bed1" });
    const r = planDoorUse(DOORS, states(0), -0.8, 4.2, 0 /* facing north, away from it */);
    expect(r.ok).toBe(false); expect(r.reason).toBe("too_far");
  });
  it("no_door for an unknown id and when nothing is near", () => {
    expect(planDoorUse(DOORS, states(0), 0, 0, 0, "nope")).toMatchObject({ ok: false, reason: "no_door" });
    expect(planDoorUse(DOORS, states(0), 40, 40, 0)).toMatchObject({ ok: false, reason: "no_door", doorId: null });
  });
  it("a toggle while the leaf is mid-swing reverses it (target flips, no refusal) when the walker is clear", () => {
    const s = states(0); s[1]!.open = 0.4; s[1]!.target = 1;
    expect(planDoorUse(DOORS, s, -0.8, 3.3, south, "door_bed1")).toMatchObject({ ok: true, reason: "closing", target: 0 });
  });
});

describe("W2 leafSweepStep: a swinging leaf pushes a standing walker out predictably", () => {
  const baked = openHull(nav, "door_bed1")!;
  it("a walker standing in the arc ends clear of the open leaf, never jumps more than 0.3 m a step, same result every run", () => {
    const run = () => {
      const others = emptyWorld(); let p: Pt = [-0.8, 2.2], open = 0, held = 0, maxStep = 0;
      for (let k = 1; k <= 60; k++) {
        const r = leafSweepStep(others, bed1, baked, open, k / 60, p); if (r.held) held++;
        maxStep = Math.max(maxStep, Math.hypot(r.pos[0] - p[0], r.pos[1] - p[1])); p = r.pos; open = r.open;
      }
      return { p, open, held, maxStep };
    };
    const a = run(), b = run();
    expect(a.held).toBe(0); expect(a.open).toBe(1); expect(a.maxStep).toBeLessThan(0.3);
    expect(hullDistance(leafHull(bed1, baked, 1), a.p[0], a.p[1])).toBeGreaterThanOrEqual(WALK_R + 0.03);
    expect(b).toEqual(a);
  });
  it("a walker with a wall at their back cannot be pushed out: the leaf waits (held) and its angle does not change", () => {
    // the room is 0.6 m wide between the leaf's arc and a wall: pushing the walker would put them inside the wall
    const wall = box(-1.6, 1.7, -0.95, 2.1), others = worldWith([{ n: "wall", z0: 0, z1: 3, hull: wall }, { n: "wall2", z0: 0, z1: 3, hull: box(-0.95, 1.2, -0.3, 1.5) }]);
    let p: Pt = [-0.7, 1.75], open = 0, heldAny = false;
    for (let k = 1; k <= 60; k++) { const r = leafSweepStep(others, bed1, baked, open, k / 60, p); if (r.held) { heldAny = true; expect(r.open).toBe(open); expect(r.pos).toEqual(p); } p = r.pos; open = r.open; }
    expect(heldAny).toBe(true);
  });
});

describe("W2 face stand-off: the camera does not end nose-to-face with a leaf", () => {
  const leaf = box(0, -1, 0.05, 1);   // a leaf standing in the plane x = 0, face towards -x
  const w = worldWith([{ n: "leaf", z0: 0, z1: 2.4, hull: leaf }]);
  it("rayHullDistance measures to the face", () => {
    expect(rayHullDistance(leaf, -0.3, 0, 1, 0)).toBeCloseTo(0.3, 6); expect(rayHullDistance(leaf, -0.3, 0, -1, 0)).toBe(Infinity);
  });
  it("walking forward into the face stops 0.45 m away, not at the 0.22 m body radius", () => {
    let x = -1.2;
    for (let i = 0; i < 80; i++) { x += 0.02; const [nx] = faceStandoff(w, [leaf], x, 0, 1, 0); x = nx; }
    expect(x).toBeCloseTo(-FACE_STANDOFF, 2); expect(-x).toBeGreaterThan(WALK_R + 0.2);
  });
  it("a configurable stand-off", () => { const [x] = faceStandoff(w, [leaf], -0.2, 0, 1, 0, 0.7); expect(x).toBeLessThanOrEqual(-0.5 + 1e-6); });
  it("walking past the face (parallel) or looking away is not affected", () => {
    expect(faceStandoff(w, [leaf], -0.3, 0, 0, 1)).toEqual([-0.3, 0]);      // moving along the leaf, 0.3 m off
    expect(faceStandoff(w, [leaf], -0.3, 0, -1, 0)).toEqual([-0.3, 0]);     // looking away
    expect(faceDistance([leaf], 0.4, 0, 1, 0)).toBe(Infinity);              // behind the leaf
  });
  it("a dead end (a wall behind the walker) keeps the old position instead of pushing into the wall", () => {
    const tight = worldWith([{ n: "leaf", z0: 0, z1: 2.4, hull: leaf }, { n: "back", z0: 0, z1: 3, hull: box(-0.62, -1, -0.5, 1) }]);
    expect(faceStandoff(tight, [leaf], -0.3, 0, 1, 0)).toEqual([-0.3, 0]);
  });
  it("the pinch at the Bedroom 1 door is still passable: walking south along the open leaf at x -0.66 is not held back", () => {
    const hull = openHull(nav, "door_bed1")!;
    for (let y = 2.9; y > 1.2; y -= 0.1) expect(faceStandoff(buildWorld(nav), [hull], -0.66, y, 0, -1)).toEqual([-0.66, y]);
  });
});
