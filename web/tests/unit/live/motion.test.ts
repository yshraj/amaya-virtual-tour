import { describe, expect, it } from "vitest";
import { angleDelta, detentPull, inertiaTravel, moveDuration, nearestStop, sampleMove, smoothDamp, wrap360 } from "@/live/motion/maths";
import { cubicBezier, easePremium } from "@/live/motion/tokens";

describe("smoothDamp (critically damped follow)", () => {
  it("converges to the target without overshoot", () => {
    let v = 0, x = 0;
    let maxX = -Infinity;
    for (let i = 0; i < 300; i++) {
      const r = smoothDamp(x, 10, v, 0.08, 1 / 60);
      x = r.value; v = r.velocity;
      maxX = Math.max(maxX, x);
    }
    expect(maxX).toBeLessThanOrEqual(10 + 1e-9);
    expect(x).toBeCloseTo(10, 3);
  });

  it("integrates the same at 60 Hz and 120 Hz to within a small tolerance", () => {
    const run = (step: number) => {
      let v = 0, x = 0;
      for (let t = 0; t < 0.2 - 1e-9; t += step) ({ value: x, velocity: v } = smoothDamp(x, 10, v, 0.08, step));
      return x;
    };
    expect(Math.abs(run(1 / 60) - run(1 / 120))).toBeLessThan(0.2);
  });

  it("with tau 80 ms the value is about 63% of the step after one tau", () => {
    let v = 0, x = 0;
    const steps = 800;
    for (let i = 0; i < steps; i++) ({ value: x, velocity: v } = smoothDamp(x, 100, v, 0.08, 0.08 / steps));
    expect(x).toBeGreaterThan(55);
    expect(x).toBeLessThan(75);
  });
});

describe("sampleMove (quintic, velocity carrying)", () => {
  it("with zero initial velocity matches smootherstep at the midpoint", () => {
    expect(sampleMove(0, 0, 90, 2, 1).pos).toBeCloseTo(45, 6);
  });

  it("starts at a0 with the initial velocity and ends at rest on a1", () => {
    const s0 = sampleMove(10, 40, 100, 2, 0);
    expect(s0.pos).toBeCloseTo(10, 9);
    expect(s0.vel).toBeCloseTo(40, 6);
    const end = sampleMove(10, 40, 100, 2, 2);
    expect(end.done).toBe(true);
    expect(end.pos).toBe(100);
    expect(end.vel).toBe(0);
  });

  it("is velocity-continuous: a small time step changes velocity only slightly", () => {
    const a = sampleMove(0, 30, 120, 2.5, 0.5).vel;
    const b = sampleMove(0, 30, 120, 2.5, 0.5 + 1e-4).vel;
    expect(Math.abs(a - b)).toBeLessThan(0.05);
  });

  it("velocity is near zero at the end of the move", () => {
    expect(sampleMove(0, 0, 50, 1.5, 1.499).vel).toBeLessThan(1);
  });
});

describe("durations and angles", () => {
  it("quarter turn about 1.5 s, half turn about 2.5 s", () => {
    expect(moveDuration(90)).toBeCloseTo(1.5, 6);
    expect(moveDuration(180)).toBeCloseTo(2.5, 6);
    expect(moveDuration(-90)).toBeCloseTo(1.5, 6);
  });

  it("wraps across 0 and 360", () => {
    expect(wrap360(-10)).toBeCloseTo(350, 9);
    expect(wrap360(370)).toBeCloseTo(10, 9);
    expect(angleDelta(10, 350)).toBeCloseTo(20, 9);
    expect(angleDelta(350, 10)).toBeCloseTo(-20, 9);
  });

  it("nearest stop across the wrap", () => {
    expect(nearestStop(357, [0, 70, 180, 290]).index).toBe(0);
    expect(nearestStop(285, [0, 70, 180, 290]).index).toBe(3);
  });

  it("soft detent pulls inside the band and leaves outside untouched", () => {
    const stops = [0, 70, 180, 290];
    expect(detentPull(90, stops, 6, 0.35)).toBe(90);
    const inside = detentPull(3, stops, 6, 0.35);
    expect(inside).toBeLessThan(3);
    expect(inside).toBeGreaterThan(0);
  });

  it("inertia travel is v0 * frame / (1 - decay)", () => {
    expect(inertiaTravel(100, 0.92, 16)).toBeCloseTo((100 * 0.016) / 0.08, 9);
  });
});

describe("cubic bezier premium ease", () => {
  it("hits the endpoints and is monotone", () => {
    expect(easePremium(0)).toBe(0);
    expect(easePremium(1)).toBe(1);
    let prev = -1;
    for (let x = 0; x <= 1; x += 0.05) {
      const y = easePremium(x);
      expect(y).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = y;
    }
  });
  it("linear bezier is the identity", () => {
    expect(cubicBezier(0, 0, 1, 1)(0.3)).toBeCloseTo(0.3, 3);
  });
});
