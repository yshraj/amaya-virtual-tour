import { describe, expect, it } from "vitest";
import { createStall, STALL_DEFAULT } from "@/lib/live3d/stall";

const run = (st: ReturnType<typeof createStall>, frames: number, pos: (i: number) => [number, number], want = 1, dt = 1 / 60) => {
  const hits: number[] = [];
  for (let i = 0; i < frames; i++) { const [x, y] = pos(i); if (st.step(x, y, want, dt)) hits.push(i); }
  return hits;
};

describe("F-1 walk stall detector", () => {
  it("a walker that keeps moving is never stalled", () => {
    const st = createStall(); st.reset(0, 0);
    expect(run(st, 600, (i) => [i * 0.02, 0])).toEqual([]);                  // 1.2 m/s for 10 s
  });
  it("pressing into an obstacle (no progress while trying to move) reports a stall after about 0.7 s, once per 0.7 s", () => {
    const st = createStall(); st.reset(-3, 5.17);
    const hits = run(st, 180, () => [-3, 5.17]);                              // 3 s at the same spot
    expect(hits.length).toBe(4);
    expect(hits[0]! / 60).toBeGreaterThan(STALL_DEFAULT.secs - 0.05);
    expect(hits[0]! / 60).toBeLessThan(STALL_DEFAULT.secs + 0.1);
  });
  it("turning in place at the start of a walk is not a stall (it does not want to move forward yet)", () => {
    const st = createStall(); st.reset(0, 0);
    expect(run(st, 300, () => [0, 0], 0.1)).toEqual([]);                      // 5 s turning
  });
  it("slow creeping above the movement threshold is not a stall", () => {
    const st = createStall(); st.reset(0, 0);
    expect(run(st, 600, (i) => [i * 0.003, 0])).toEqual([]);                  // 0.18 m/s
  });
  it("after a stall is reported the clock restarts from the current spot (a re-planned route gets a fair start)", () => {
    const st = createStall(); st.reset(0, 0);
    const first = run(st, 45, () => [0, 0]);                                  // the report comes at frame 43, 2 frames left
    expect(first.length).toBe(1);
    expect(run(st, 30, () => [0, 0])).toEqual([]);                            // 0.5 s: not yet
  });
  it("reset starts a fresh walk", () => {
    const st = createStall(); st.reset(0, 0);
    run(st, 30, () => [0, 0]); st.reset(5, 5);
    expect(run(st, 30, () => [5, 5])).toEqual([]);
  });
});
