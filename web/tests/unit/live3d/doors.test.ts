import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { buildWorld, type Nav } from "../../../src/lib/live3d/collision";
import { DOORS, arrivalYaw, doorNear, hullDistance, leafHull, openHull } from "../../../src/lib/live3d/doors";

const nav = JSON.parse(fs.readFileSync("public/live3d/nav.json", "utf8")) as Nav;
describe("doors", () => {
  it("every door has a baked hull in nav.json", () => { for (const d of DOORS) expect(openHull(nav, d.id), d.id).not.toBeNull(); });
  it("the open pose is the baked hull; the closed pose has the leaf's length and swings about the hinge", () => {
    for (const d of DOORS) {
      const b = openHull(nav, d.id)!; expect(leafHull(d, b, 1)).toEqual(b);
      const c = leafHull(d, b, 0), far = Math.max(...c.map((p) => Math.hypot(p[0] - d.hinge[0], p[1] - d.hinge[1])));
      expect(far, d.id).toBeGreaterThan(d.len - 0.08); expect(far, d.id).toBeLessThan(d.len + 0.08);
      // the hinge stays on the leaf at every openness
      for (const o of [0, 0.3, 0.7]) expect(Math.min(...leafHull(d, b, o).map((p) => Math.hypot(p[0] - d.hinge[0], p[1] - d.hinge[1]))), `${d.id}@${o}`).toBeLessThan(0.1);
    }
  });
  it("the main door leaf is closed across the doorway and rests on the court wall when open", () => {
    const d = DOORS[0]!, b = openHull(nav, d.id)!, c = leafHull(d, b, 0);
    const ys = c.map((p) => p[1]), xs = c.map((p) => p[0]);
    expect(Math.min(...ys)).toBeLessThan(3.9); expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(0.2);   // runs south of the hinge, in the wall line x = -2.7
  });
  it("hullDistance is 0 inside, the gap outside", () => {
    const sq: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
    expect(hullDistance(sq, 0.5, 0.5)).toBe(0); expect(hullDistance(sq, 2, 0.5)).toBeCloseTo(1, 6); expect(hullDistance(sq, 2, 2)).toBeCloseTo(Math.SQRT2, 6);
  });
  it("doorNear: in front of the doorway yes, behind no", () => {
    const d = DOORS[0]!, mid: [number, number] = [(d.sides[0][0] + d.sides[1][0]) / 2, (d.sides[0][1] + d.sides[1][1]) / 2];
    const yawTo = (x: number, y: number) => -Math.atan2(mid[0] - x, mid[1] - y);
    expect(doorNear(DOORS, mid[0] - 0.4, mid[1] + 1.2, yawTo(mid[0] - 0.4, mid[1] + 1.2))?.def.id).toBe(d.id);
    expect(doorNear(DOORS, mid[0] - 0.4, mid[1] + 1.2, yawTo(mid[0] - 0.4, mid[1] + 1.2) + Math.PI)).toBeNull();
  });
  it("arrivalYaw never faces a wall at arm's length in the living room", () => {
    const w = buildWorld(nav), z = new Map(nav.obstacles.map((o) => [o.n, o.z1]));
    const a = arrivalYaw(w, z, 3.45, 4.15, null); expect(a.clear).toBeGreaterThan(2.2);
  });

  it("facing the main door from 1.2 m west picks the main door, not the Bedroom 2 door beside it", () => {
    // forward = (-sin yaw, cos yaw): east is yaw -90 deg
    const near = doorNear(DOORS, -3.85, 4.3, -Math.PI / 2, 2.6, 1.25);
    expect(near?.def.id).toBe("door_entry");
  });
});
