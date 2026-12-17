import { describe, expect, it } from "vitest";
import { polyArea, traceOutlines } from "../../src/lib/hero/outline";

function mk(w: number, h: number, draw: (x: number, y: number) => number) {
  const slot = new Uint16Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) slot[y * w + x] = draw(x, y);
  return slot;
}

describe("traceOutlines", () => {
  it("traces an L shape, not its bounding box", () => {
    const w = 80, h = 80;
    // L: a 20x60 bar plus a 40x20 foot. Pixel count = 20*60 + 40*20 = 2000
    const slot = mk(w, h, (x, y) => ((x >= 10 && x < 30 && y >= 10 && y < 70) || (x >= 30 && x < 70 && y >= 50 && y < 70) ? 1 : 0));
    const o = traceOutlines(w, h, slot, (s) => s === 1);
    expect(o).toHaveLength(1);
    expect(Math.abs(o[0]!.area - 2000)).toBeLessThan(40);
    expect(o[0]!.area).toBeLessThan(3600 * 0.7);          // the bounding box would be 60x60 = 3600
    expect(o[0]!.pts.length).toBeLessThanOrEqual(8);
  });

  it("does not include a neighbouring group's pixels", () => {
    const w = 100, h = 40;
    const slot = mk(w, h, (x, y) => (y < 10 || y > 30 ? 0 : x >= 10 && x < 40 ? 1 : x >= 45 && x < 80 ? 2 : 0));
    const o = traceOutlines(w, h, slot, (s) => s === 1);
    const xs = o[0]!.pts.map((p) => p[0]);
    expect(Math.max(...xs)).toBeLessThanOrEqual(40);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(10);
  });

  it("drops detached specks and fills enclosed holes", () => {
    const w = 80, h = 60;
    const slot = mk(w, h, (x, y) => {
      if (x >= 10 && x < 50 && y >= 10 && y < 50) return x >= 25 && x < 30 && y >= 25 && y < 30 ? 0 : 1;   // square with a hole
      if (x === 75 && y === 5) return 1;                                                                 // stray pixel
      return 0;
    });
    const o = traceOutlines(w, h, slot, (s) => s === 1);
    expect(o).toHaveLength(1);
    expect(o[0]!.area).toBeGreaterThan(1550);
    expect(Math.max(...o[0]!.pts.map((p) => p[0]))).toBeLessThan(60);
  });

  it("returns nothing for an empty group and has a stable polygon area", () => {
    expect(traceOutlines(4, 4, new Uint16Array(16), (s) => s === 1)).toEqual([]);
    expect(polyArea([[0, 0], [4, 0], [4, 3], [0, 3]])).toBe(12);
  });
});
