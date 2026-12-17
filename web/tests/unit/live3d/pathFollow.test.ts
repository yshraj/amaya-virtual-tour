import { describe, it, expect } from "vitest";
import { advanceWaypoint, type Pt } from "@/lib/live3d/pathFollow";

// The route Bedroom 3 -> Bedroom 1 from the 2026-12-11 recording review (reproduced in desktop Chrome: the walker stopped at (0.38, 3.45) and spun at 66 deg/s for 60 s).
const ROUTE: Pt[] = [[0.225, 10.025], [0.725, 6.825], [0.825, 3.575], [0.875, 3.475], [-0.375, 3.425], [-0.675, 2.825], [-0.675, 1.775], [-1.025, 1.125]];

describe("advanceWaypoint", () => {
  it("drops a waypoint the walker passed without coming within 0.3 m of it (the stalled corner)", () => {
    expect(advanceWaypoint(ROUTE, 3, 0.38, 3.45)).toBeGreaterThanOrEqual(4);
  });
  it("keeps the nearest corner while the walker is still before it", () => {
    expect(advanceWaypoint(ROUTE, 2, 0.77, 3.95)).toBe(2);
    expect(advanceWaypoint(ROUTE, 3, 1.2, 3.8)).toBe(3);         // 0.46 m from the corner and not past it
  });
  it("still drops a waypoint within reach", () => {
    expect(advanceWaypoint(ROUTE, 3, 0.85, 3.5)).toBeGreaterThanOrEqual(4);
  });
  it("never skips beyond the last waypoint and does not skip a leg the walker is far from", () => {
    expect(advanceWaypoint(ROUTE, 0, 0.5, 9.0)).toBe(1);          // the start point is behind the walker: dropped, the next corner is not
    expect(advanceWaypoint(ROUTE, 7, -1.0, 1.1)).toBe(7);
    expect(advanceWaypoint(ROUTE, 3, 3.0, 3.45)).toBe(3);        // far off the leg sideways: not passed
  });
  it("the look-ahead from the advanced waypoint never lands on the walker (the spin condition)", () => {
    const x = 0.38, y = 3.45, i = advanceWaypoint(ROUTE, 3, x, y);
    expect(Math.hypot(ROUTE[i]![0] - x, ROUTE[i]![1] - y)).toBeGreaterThan(0.3);
  });
});
