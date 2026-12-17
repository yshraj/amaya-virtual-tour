// 2026-12-14: the round column the official sheet draws at the balcony's south-east corner (centre 4.545, -0.526, diameter 0.95).
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { WALK_R, type Nav } from "@/lib/live3d/collision";
import { PLANTER } from "@/lib/live3d/balconyPlant";

const nav = JSON.parse(fs.readFileSync("public/live3d/nav.json", "utf8")) as Nav;
const span = (n: string, axis: 0 | 1) => { const v = nav.obstacles.find((o) => o.n === n)!.hull.map((p) => p[axis]); return [Math.min(...v), Math.max(...v)] as const; };

describe("balcony column", () => {
  it("is in the walk's collision data, floor to soffit, where the sheet draws it", () => {
    const c = nav.obstacles.find((o) => o.n === "column_bal")!;
    expect([c.z0, c.z1]).toEqual([-0.03, 3.05]);
    const [x0, x1] = span("column_bal", 0), [y0, y1] = span("column_bal", 1);
    expect((x0 + x1) / 2).toBeCloseTo(4.545, 2); expect((y0 + y1) / 2).toBeCloseTo(-0.526, 2); expect(x1 - x0).toBeCloseTo(0.95, 1);
  });
  it("leaves room to walk past it to both rails", () => {
    expect(span("rail_e", 0)[0] - span("column_bal", 0)[1]).toBeGreaterThan(2 * WALK_R);
    expect(span("column_bal", 1)[0] - span("rail_s", 1)[1]).toBeGreaterThan(2 * WALK_R);
  });
  it("has the planter clear of it, and the runtime plant follows the planter", () => {
    expect(span("planter", 0)[1]).toBeLessThan(span("column_bal", 0)[0]);
    expect((span("planter", 0)[0] + span("planter", 0)[1]) / 2).toBeCloseTo(PLANTER.x, 2);
    expect((span("planter", 1)[0] + span("planter", 1)[1]) / 2).toBeCloseTo(PLANTER.y, 2);
  });
});
