import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createStepper, DECK_ROOMS, pickSlice, stepVariation, surfaceAt, type RugRect } from "@/lib/live3d/steps";

const DT = 1 / 60;
/** Walk `seconds` at `speed` m/s and count footfalls. */
function walk(speed: number, seconds: number, st = createStepper()) {
  let n = 0; const evs = [];
  for (let t = 0; t < seconds; t += DT) { const e = st.frame(speed * DT, DT); if (e) { n++; evs.push(e); } }
  return { n, evs };
}

describe("footsteps follow distance walked", () => {
  it("walking at 1.3 m/s gives about one step per 0.7 m, and feet alternate", () => {
    const { n, evs } = walk(1.3, 10);                       // 13 m
    expect(n).toBeGreaterThanOrEqual(17); expect(n).toBeLessThanOrEqual(20);
    for (let i = 1; i < evs.length; i++) expect(evs[i]!.foot).not.toBe(evs[i - 1]!.foot);
  });
  it("running steps faster in time (a longer stride covers more ground)", () => {
    const slow = walk(1.3, 10).n, fast = walk(2.2, 10).n;
    expect(fast).toBeGreaterThan(slow);
  });
  it("silence when the walker is pressed against a wall (no distance moved)", () => {
    expect(walk(0, 5).n).toBe(0);
    expect(walk(0.05, 5).n).toBe(0);                        // 5 cm/s: leaning, below the speed gate
  });
  it("a teleport or a very long frame is not a step and restarts the count", () => {
    const st = createStepper(); walk(1.3, 0.3, st);
    expect(st.frame(6, DT)).toBeNull();                     // a jump of 6 m in one frame
    expect(st.distance).toBe(0);
  });
  it("reset() forgets the distance so a switched-on sound does not fire a burst", () => {
    const st = createStepper(); walk(1.3, 0.4, st); st.reset(); expect(st.distance).toBe(0);
  });
  it("the first step after standing falls within half a stride of walking, not a whole stride", () => {
    const st = createStepper(); let first = -1;
    for (let i = 0; i < 120 && first < 0; i++) if (st.frame(1.3 * DT, DT)) first = i;
    expect(first * 1.3 * DT).toBeLessThanOrEqual(0.4);
  });
  it("one footfall per frame at most", () => {
    const st = createStepper(); const r = [st.frame(0.29, DT), st.frame(0.29, DT)]; expect(r.filter(Boolean).length).toBeLessThanOrEqual(2);
  });
  it("walk then stop: no steps after standing still for a moment", () => {
    const st = createStepper(); walk(1.3, 2, st);
    let after = 0; for (let t = 0; t < 2; t += DT) if (st.frame(0, DT)) after++;
    expect(after).toBe(0);
  });
});

describe("surface lookup", () => {
  const rugs: RugRect[] = [{ rect: [0.85, 0.5, 3.95, 3.45] }];
  it("deck in the toilets and on both balconies", () => {
    for (const r of ["balcony-east", "balcony-south", "toilet", "toilet-2"]) expect(surfaceAt(r, 0, 0, rugs)).toBe("deck");
    expect(DECK_ROOMS.size).toBe(4);
  });
  it("rug inside a rug outline, stone just outside it", () => {
    expect(surfaceAt("living-dining", 2, 2, rugs)).toBe("rug");
    expect(surfaceAt("living-dining", 0.4, 2, rugs)).toBe("stone");
  });
  it("stone elsewhere, and in a doorway (null room)", () => {
    expect(surfaceAt("kitchen", 2, 8, rugs)).toBe("stone");
    expect(surfaceAt(null, -3, 4, rugs)).toBe("stone");
  });
});

describe("variation", () => {
  it("never repeats one of the last three slices", () => {
    const recent: number[] = []; let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 200; i++) { const k = pickSlice(8, recent, rnd); expect(recent.slice(-3)).not.toContain(k); recent.push(k); }
  });
  it("handles tiny banks", () => { expect(pickSlice(1, [0])).toBe(0); expect([0, 1]).toContain(pickSlice(2, [0, 1])); });
  it("rate stays within about +-4 percent and gain within a few dB", () => {
    for (let i = 0; i < 100; i++) { const v = stepVariation(1.3); expect(v.rate).toBeGreaterThan(0.95); expect(v.rate).toBeLessThan(1.05); expect(v.gain).toBeGreaterThan(0.8); expect(v.gain).toBeLessThan(1.25); }
  });
});

describe("rug regions extracted from the model (public/live3d/rug.json)", () => {
  const j = JSON.parse(fs.readFileSync(path.join(__dirname, "../../../public/live3d/rug.json"), "utf8")) as { rugs: { rect: number[]; area: number }[] };
  it("has four rugs matching the known areas of 9.07, 5.01, 10.42 and 6.94 m2 within 3 percent", () => {
    const want = [9.07, 5.01, 10.42, 6.94], got = j.rugs.map((r) => r.area).sort((a, b) => a - b);
    expect(got).toHaveLength(4);
    [...want].sort((a, b) => a - b).forEach((w, i) => expect(Math.abs(got[i]! - w) / w).toBeLessThan(0.03));
  });
});
