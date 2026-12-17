import { describe, expect, it } from "vitest";
import { Ring, type RingSet } from "@/live/camera/ring";

// A small synthetic ring with uneven spacing (dense near 0 and 180, sparse between), like the eased P1 table.
function makeSet(): RingSet {
  const az: number[] = [];
  const n = 12;
  for (let i = 0; i < n; i++) {
    const u = i / n;
    const e = u - (0.5 / Math.PI) * Math.sin(2 * Math.PI * u);
    az.push(+(360 * e).toFixed(4));
  }
  return {
    frameSize: [1280, 720],
    stops: [{ id: "H1d", azimuth: 0 }],
    frames: az.map((a, i) => ({ i, file: `f${i}.jpg`, az: a })),
  };
}

describe("Ring mapping", () => {
  const ring = new Ring(makeSet());

  it("maps an exact frame azimuth to that frame", () => {
    const p = ring.position(ring.az[4]!);
    expect(p.a).toBe(4);
    expect(p.t).toBeCloseTo(0, 6);
  });

  it("wraps: an angle just below 360 brackets the last frame and frame 0", () => {
    const p = ring.position(359.9);
    expect(p.a).toBe(ring.n - 1);
    expect(p.b).toBe(0);
    expect(p.t).toBeGreaterThan(0);
    expect(p.t).toBeLessThan(1);
  });

  it("uses the table, not uniform degrees", () => {
    const mid = ring.position((ring.az[3]! + ring.az[4]!) / 2);
    expect(mid.a).toBe(3);
    expect(mid.t).toBeCloseTo(0.5, 3);
  });

  it("bracketLoaded fills a gap with its loaded neighbours", () => {
    const loaded = (i: number) => i % 4 === 0;
    const p = ring.bracketLoaded(ring.az[5]!, loaded);
    expect(p).not.toBeNull();
    expect(p!.a).toBe(4);
    expect(p!.b).toBe(8);
    expect(p!.t).toBeCloseTo((ring.az[5]! - ring.az[4]!) / (ring.az[8]! - ring.az[4]!), 4);
  });

  it("bracketLoaded returns null when nothing is loaded", () => {
    expect(ring.bracketLoaded(10, () => false)).toBeNull();
  });

  it("load order covers every frame exactly once and starts with the coarse set", () => {
    const order = ring.loadOrder(4);
    expect(order.length).toBe(ring.n);
    expect(new Set(order).size).toBe(ring.n);
    expect(order[0]).toBe(0);
  });
});
