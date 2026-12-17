import { describe, expect, it } from "vitest";
import { glideAt, glideSpeed } from "@/lib/walk/glideCurve";

describe("walk glide curve (polish D5)", () => {
  it("without a carried speed it is the old smoothstep", () => {
    for (const k of [0, 0.1, 0.3, 0.5, 0.8, 1]) expect(glideAt({ from: 0.2, target: 0.6, m0: 0 }, k)).toBeCloseTo(0.2 + 0.4 * (k * k * (3 - 2 * k)), 10);
  });
  it("ends on the target at rest", () => {
    const g = { from: 0.1, target: 0.5, m0: 0.3, t0: 0, ms: 1000 };
    expect(glideAt(g, 1)).toBeCloseTo(0.5, 10);
    expect(glideSpeed(g, 999.9)).toBeCloseTo(0, 3);
  });
  it("a retarget starts with the speed on screen (no stop)", () => {
    const a = { from: 0, target: 0.4, m0: 0, t0: 0, ms: 1000 };
    const v = glideSpeed(a, 500);                       // mid-glide: fastest point
    expect(v).toBeGreaterThan(0);
    const p = glideAt(a, 0.5), ms = 1200, d = 0.8 - p;
    const b = { from: p, target: 0.8, m0: Math.min(v * ms, d * 1.5), t0: 500, ms };
    expect(glideSpeed(b, 500)).toBeCloseTo(Math.min(v, (d * 1.5) / ms), 6);
  });
  it("a carried speed below 3x the distance never overshoots", () => {
    const g = { from: 0, target: 1, m0: 1.5 };
    let last = -1;
    for (let k = 0; k <= 1.0001; k += 0.01) { const x = glideAt(g, k); expect(x).toBeGreaterThanOrEqual(last - 1e-12); expect(x).toBeLessThanOrEqual(1 + 1e-12); last = x; }
  });
});
