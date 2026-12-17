import { describe, expect, it } from "vitest";
import { coverRect, coverTexTransform, encodeHome, encodeTower, labelAtUv, labelsFromRGBA, viewportToImageUv } from "@/live/proxy/idmap";

describe("ID encoding (P2 scheme)", () => {
  it("round-trips a home index and a tower code", () => {
    const W = 2, H = 1;
    const px = [...encodeHome(300), 255, ...encodeTower(2), 255];
    const labels = labelsFromRGBA(px, W, H, false);
    expect(labels[0]).toBe(300);
    expect(labels[1]).toBe(1002);
  });

  it("flips bottom-up readback rows", () => {
    const W = 1, H = 2;
    // bottom-up: first row is the bottom of the image
    const bottomUp = [...encodeHome(5), 255, ...encodeHome(9), 255];
    const labels = labelsFromRGBA(bottomUp, W, H, true);
    expect(labels[0]).toBe(9); // top row of the image is the last row read back
    expect(labels[1]).toBe(5);
  });

  it("treats a zero-alpha or empty pixel as label 0", () => {
    expect(labelsFromRGBA([0, 0, 0, 0], 1, 1, false)[0]).toBe(0);
  });
});

describe("cover fit (same as registeredCamera.visibleRect)", () => {
  it("a 16:9 image in a 16:9 viewport shows everything", () => {
    const r = coverRect(1920, 1080, 960, 540);
    expect(r.x).toBeCloseTo(0, 9);
    expect(r.w).toBeCloseTo(1920, 6);
    expect(r.scale).toBeCloseTo(0.5, 9);
  });

  it("a tall viewport crops the sides of a landscape image, centred", () => {
    const r = coverRect(1920, 1080, 390, 844);
    expect(r.h).toBeCloseTo(1080, 6);
    expect(r.x).toBeCloseTo((1920 - r.w) / 2, 6);
    expect(r.x).toBeGreaterThan(0);
  });

  it("viewport corners map to image corners of the visible rectangle", () => {
    const tl = viewportToImageUv(0, 0, 1920, 1080, 390, 844);
    const br = viewportToImageUv(390, 844, 1920, 1080, 390, 844);
    expect(tl.u).toBeGreaterThan(0);
    expect(br.u).toBeLessThan(1);
    expect(tl.v).toBeCloseTo(0, 9);
    expect(br.v).toBeCloseTo(1, 9);
  });

  it("texture transform keeps a texel-centred sample inside the texture", () => {
    const t = coverTexTransform(1920, 1080, 1440, 900);
    const u0 = t.off[0] + 0 * t.scl[0];
    const u1 = t.off[0] + 1 * t.scl[0];
    expect(u0).toBeGreaterThanOrEqual(0);
    expect(u1).toBeLessThanOrEqual(1);
  });

  it("labelAtUv reads the label under a normalised point", () => {
    const labels = new Int32Array([1, 2, 3, 4]); // 2x2
    expect(labelAtUv(labels, 2, 2, 0.9, 0.1)).toBe(2);
    expect(labelAtUv(labels, 2, 2, 0.1, 0.9)).toBe(3);
    expect(labelAtUv(labels, 2, 2, 1.2, 0.1)).toBe(0);
  });
});
