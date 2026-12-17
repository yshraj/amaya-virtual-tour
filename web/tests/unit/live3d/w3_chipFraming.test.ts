import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { buildWorld, rayHullDistance, type Nav } from "../../../src/lib/live3d/collision";
import { CHIP_POSES, validatePose } from "../../../src/lib/live3d/chipPoses";

// What the central 60 percent of the frame holds for the Bedroom 1 and Kitchen poses, from nav.json (frame +-36 degrees of a 68 degree lens at 16:10; yaw + a is to the LEFT).
const nav = JSON.parse(fs.readFileSync("public/live3d/nav.json", "utf8")) as Nav, w = buildWorld(nav), z1 = new Map(nav.obstacles.map((o) => [o.n, o.z1]));
function central(id: string) {
  const p = CHIP_POSES[id]!, out: { a: number; name: string; d: number }[] = [];
  for (let a = -36; a <= 36; a += 6) {
    const r = ((p.yaw + a) * Math.PI) / 180, fx = -Math.sin(r), fy = Math.cos(r); let d = 1e9, name = "";
    for (const q of w.polys) { if ((z1.get(q.n) ?? 0) < 0.3) continue; const t = rayHullDistance(q.h, p.x, p.y, fx, fy); if (t < d) { d = t; name = q.n; } }
    out.push({ a, name, d });
  }
  return out;
}
describe("W3 Bedroom 1 and Kitchen framing", () => {
  it("Bedroom 1 (-1.0, 1.1, yaw 100, pitch -4): the bed fills the centre, no wardrobe door in the middle 50 percent, never the TV, validator clean", () => {
    const c = central("S9"), bed = c.filter((r) => r.name.startsWith("Object418"));
    expect(bed.length).toBeGreaterThanOrEqual(8);                                       // 8 of 13 rays: the bed (0.7 to 1.1 m away) is the centre of the picture
    expect(c.filter((r) => Math.abs(r.a) <= 24).some((r) => r.name.startsWith("wd_"))).toBe(false);
    expect(c.some((r) => /^b1_tv/.test(r.name))).toBe(false);
    expect(c.some((r) => r.d < 0.6)).toBe(false);                                       // nothing within 0.6 m in front
    const v = validatePose(nav, CHIP_POSES.S9!, undefined, w); expect(v.issues).toEqual([]); expect(v.metrics.tvAngle).toBeGreaterThan(100);
  });
  it("Kitchen (2.6, 8.5, yaw -68): the counter run fills the frame, the north wall only at the far left, upper cabinets inside the frame", () => {
    const c = central("S5"), counter = c.filter((r) => r.name === "k_top");
    expect(counter.length).toBeGreaterThanOrEqual(9);                                  // 9 of 13 rays hit the counter (1.7 to 2.1 m away)
    expect(c.filter((r) => r.a <= 12 && r.a >= -36).every((r) => r.name === "k_top")).toBe(true);
    expect(c.some((r) => /^k_tall/.test(r.name))).toBe(false);
    const p = CHIP_POSES.S5!, east = 4.27 - p.x, top = 1.5 + east * Math.tan((34 * Math.PI) / 180);   // frame top, straight ahead, at the counter's front edge
    expect(top).toBeGreaterThan(2.4 + 0.2);                                            // upper cabinets (2.4 m) and a hood are not cropped
    expect(validatePose(nav, p, undefined, w).issues).toEqual([]);
  });
  it("A1 Vestibule (-0.9, 3.6, yaw -90, 2026-12-10): looks east into the home; nothing within 0.9 m in the central frame", () => {
    const c = central("S1");
    expect(c.filter((r) => Math.abs(r.a) <= 24).every((r) => r.d > 0.9)).toBe(true);
    expect(c.filter((r) => Math.abs(r.a) <= 6).every((r) => r.d > 2.0)).toBe(true);                  // the living room opens ahead (sofa about 2.3 m, glazing 5 m)
  });
  it("Bedroom 2 (-7.4, 1.9, yaw -125, 2026-12-13): the bed is the centre of the picture, not a blank wall; the TV wall is behind the shoulder", () => {
    const c = central("S7");
    expect(c.filter((r) => /^b2_(bed|head|matt|duvet|pillow|bench)/.test(r.name)).length).toBeGreaterThanOrEqual(6);
    expect(Math.min(...c.map((r) => r.d))).toBeGreaterThan(0.6);
    expect(c.some((r) => /^b2_(tv|media)/.test(r.name))).toBe(false);
  });
});
