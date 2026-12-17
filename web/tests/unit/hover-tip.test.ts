import { describe, expect, it } from "vitest";
import { placeTip } from "../../src/components/experience/HoverTip";

const inside = (p: { left: number; top: number }, w: number, h: number, vw: number, vh: number) =>
  p.left >= 0 && p.top >= 0 && p.left + w <= vw && p.top + h <= vh;

describe("placeTip (BUG-09: the pointer label is never clipped)", () => {
  const W = 260, H = 36;
  it("sits down-right of the pointer in open space", () => {
    expect(placeTip(300, 300, W, H, 1440, 900)).toEqual({ left: 314, top: 314 });
  });
  it("flips left at the right edge and up at the bottom edge", () => {
    const r = placeTip(1400, 300, W, H, 1440, 900);
    expect(r.left + W).toBeLessThanOrEqual(1400);
    const b = placeTip(300, 880, W, H, 1440, 900);
    expect(b.top + H).toBeLessThanOrEqual(880);
  });
  it("stays inside the viewport for every pointer position, at both audit sizes", () => {
    for (const [vw, vh] of [[1440, 900], [1366, 768], [1100, 700], [390, 844]] as const)
      for (let x = 0; x <= vw; x += 7) for (let y = 0; y <= vh; y += 7)
        expect(inside(placeTip(x, y, W, H, vw, vh), W, H, vw, vh)).toBe(true);
  });
  it("flips to the other side of the pointer instead of covering the view dock", () => {
    const dock = { left: 940, top: 300, right: 1076, bottom: 560 };
    const r = placeTip(780, 330, W, H, 1100, 700, [dock]);
    expect(r.left + W).toBeLessThanOrEqual(780);
    expect(placeTip(300, 330, W, H, 1100, 700, [dock])).toEqual({ left: 314, top: 344 });   // no overlap: unchanged
  });
  it("clamps at the left and top edges when flipping would leave the viewport", () => {
    const r = placeTip(5, 5, W, H, 1440, 900);
    expect(r.left).toBeGreaterThanOrEqual(0); expect(r.top).toBeGreaterThanOrEqual(0);
    const n = placeTip(100, 890, 300, H, 200, 900);   // label wider than the space
    expect(n.left).toBeGreaterThanOrEqual(10);
  });
});
