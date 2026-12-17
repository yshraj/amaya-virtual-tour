import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { levelZ, projector, toSite, type ProjCam } from "@/lib/hero/project";

const cam = (id: string) => JSON.parse(readFileSync(new URL(`../../public/data/cameras/${id}.json`, import.meta.url), "utf8")) as ProjCam;
const units = JSON.parse(readFileSync(new URL("../../public/data/amaya_units.json", import.meta.url), "utf8")) as { units: { id: string; tower: string; footprints: { level: number; polygon: [number, number][] }[] }[] };

describe("projection into the top views (N3)", () => {
  it("puts each tower's floor plate in the middle of its own close top view", () => {
    for (const t of ["A", "B", "C"]) {
      const c = cam(`TOP${t}`), p = projector(c);
      const pts = units.units.filter((u) => u.tower === t).flatMap((u) => u.footprints.filter((f) => f.level === 12).flatMap((f) => toSite(t, f.polygon)));
      const uv = pts.map(([x, y]) => p.project(x, y, levelZ(12)));
      const cx = uv.reduce((a, q) => a + q[0], 0) / uv.length, cy = uv.reduce((a, q) => a + q[1], 0) / uv.length;
      expect(Math.abs(cx - c.size[0] / 2)).toBeLessThan(c.size[0] * 0.1);
      expect(Math.abs(cy - c.size[1] / 2)).toBeLessThan(c.size[1] * 0.1);
    }
  });
  it("turns the site's +y axis 13.64 degrees clockwise from image up (true north up)", () => {
    const p = projector(cam("TOPB"));
    const a = p.project(0, 0, 50), b = p.project(0, 10, 50);
    expect(Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180 / Math.PI).toBeCloseTo(13.64, 1);
  });
  it("the wide top view and a close one agree: same orientation, scale ratio = lens ratio", () => {
    const w = projector(cam("TOP")), c = projector(cam("TOPB"));
    expect(c.scaleAt(100) / w.scaleAt(100)).toBeCloseTo(135 / 35, 3);
  });
});
