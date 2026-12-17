import { describe, expect, it } from "vitest";
import { FILL_CAP, HL_CODE, HL_TOKENS, buildLut, clampFill, lutWidth, revealMs, revealProgress, selRimCss, slotBytes } from "@/lib/highlight/tokens";

/*
 * P7-B3: token mapping for the selection highlight v2 (brief P7-B3 "Tests": vitest for token mapping).
 * The values are the 03b 3.5 table; this file pins them so a token change is a deliberate, reviewed change.
 */
describe("highlight tokens (03b 3.5)", () => {
  it("every fill is at or under the 0.15 ceiling", () => {
    expect(FILL_CAP).toBe(0.15);
    expect(HL_TOKENS.floorFill).toBeLessThanOrEqual(FILL_CAP);
    expect(clampFill(0.9)).toBe(FILL_CAP);
    expect(clampFill(-1)).toBe(0);
    expect(clampFill(0.12)).toBe(0.12);
  });
  it("hierarchy values match the table", () => {
    expect(HL_TOKENS.hoverRimCss).toBe(1);
    expect(HL_TOKENS.hoverRimAlpha).toBe(0.55);
    expect(HL_TOKENS.hoverLift).toBe(0.04);
    expect(HL_TOKENS.selRimCss).toBe(1.5);
    expect(HL_TOKENS.selRimAlpha).toBe(0.9);
    expect(HL_TOKENS.selLift).toBe(0.12);
    expect(HL_TOKENS.dimWithHome).toBe(0.28);
    expect(HL_TOKENS.dimWithTower).toBe(0.25);
    expect(HL_TOKENS.hatchAlpha).toBe(0.12);
  });
  it("reveal lasts 380 to 420 ms on desktop and 250 ms on phone", () => {
    expect(revealMs("desktop")).toBeGreaterThanOrEqual(380);
    expect(revealMs("desktop")).toBeLessThanOrEqual(420);
    expect(revealMs("phone")).toBe(250);
  });
  it("reduced motion jumps to the end state; otherwise progress is eased 0 to 1", () => {
    expect(revealProgress(0, "desktop", true)).toBe(1);
    expect(revealProgress(0, "desktop", false)).toBe(0);
    expect(revealProgress(revealMs("desktop"), "desktop", false)).toBe(1);
    const mid = revealProgress(revealMs("desktop") / 2, "desktop", false);
    expect(mid).toBeCloseTo(0.5, 5);
    expect(revealProgress(10_000, "phone", false)).toBe(1);
  });
  it("phone rim is 2 device px; desktop rim is the CSS token", () => {
    expect(selRimCss("phone", 2)).toBe(1);
    expect(selRimCss("phone", 3)).toBeCloseTo(2 / 3, 6);
    expect(selRimCss("desktop", 2)).toBe(1.5);
  });
});

describe("style codes and lookup texture", () => {
  it("codes are distinct and 0 means nothing", () => {
    expect(HL_CODE.none).toBe(0);
    expect(new Set(Object.values(HL_CODE)).size).toBe(Object.keys(HL_CODE).length);
  });
  it("lookup width is a power of two that holds every slot", () => {
    expect(lutWidth(1)).toBe(16);
    expect(lutWidth(330 + 8)).toBe(512);
    expect(lutWidth(512)).toBe(512);
    expect(lutWidth(513)).toBe(1024);
  });
  it("buildLut maps each SlotStyle to its code and leaves the rest empty", () => {
    const styles = ["none", "selected", "hover", "dim", "floor", "floorExcluded", "hoverTower"] as const;
    const { width, data } = buildLut(styles.length, (s) => styles[s]!);
    expect(width).toBe(16);
    styles.forEach((st, s) => expect(data[s * 4]).toBe(HL_CODE[st]));
    expect(data[styles.length * 4]).toBe(0);
    expect(data[0 * 4 + 3]).toBe(255);
  });
});

describe("slot bytes for the pick-mask texture", () => {
  it("round-trips a 16-bit slot", () => {
    const slot = new Uint16Array([0, 1, 255, 256, 330, 333]);
    const b = slotBytes(slot);
    const back = Array.from(slot, (_, i) => (b[i * 2] ?? 0) + 256 * (b[i * 2 + 1] ?? 0));
    expect(back).toEqual(Array.from(slot));
  });
});
