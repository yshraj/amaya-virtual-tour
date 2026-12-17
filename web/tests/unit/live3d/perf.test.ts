import { describe, expect, it } from "vitest";
import { createPerfDetector, median, PERF_DEFAULT } from "@/lib/live3d/perf";

/** feed `seconds` of frames at a fixed interval starting at `t`; returns the final time */
function run(d: ReturnType<typeof createPerfDetector>, t: number, seconds: number, ms: number, hidden = false) {
  const end = t + seconds * 1000;
  while (t < end) { t += ms; d.frame(t, hidden); }
  return t;
}

describe("perf detector (slow-device message)", () => {
  it("median", () => { expect(median([1, 9, 5])).toBe(5); expect(median([1, 3])).toBe(2); expect(median([])).toBe(0); });
  it("never fires on 60 fps, 120 fps or 30 fps for a minute", () => {
    for (const ms of [8.3, 16.7, 33.3]) { const d = createPerfDetector(); run(d, 0, 60, ms); expect(d.snapshot().state).toBe("ok"); }
  });
  it("ignores everything during warm-up, even a terrible frame rate", () => {
    const d = createPerfDetector(); run(d, 0, PERF_DEFAULT.warmupMs / 1000 - 0.1, 200); expect(d.snapshot().state).toBe("warming"); expect(d.snapshot().counted).toBe(0);
  });
  it("fires on sustained 10 fps after two slow windows, not after one", () => {
    const d = createPerfDetector(); let t = run(d, 0, 4.2, 100);
    t = run(d, t, 5.1, 100); expect(d.snapshot().state).toBe("ok"); expect(d.snapshot().slowRun).toBe(1);
    run(d, t, 5.2, 100); expect(d.snapshot().state).toBe("slow");
  });
  it("a short stall does not fire (one window of 5 s with a 1.2 s hiccup, then 60 fps)", () => {
    const d = createPerfDetector(); let t = run(d, 0, 4.2, 16.7);
    t = run(d, t, 2, 16.7); t += 1200; d.frame(t); t = run(d, t, 30, 16.7); expect(d.snapshot().state).toBe("ok");
  });
  it("isolated 300 ms hitches inside a healthy stream do not fire (median is robust)", () => {
    const d = createPerfDetector(); let t = run(d, 0, 4.2, 16.7);
    for (let k = 0; k < 30; k++) { t = run(d, t, 1, 16.7); t += 300; d.frame(t); }
    expect(d.snapshot().state).toBe("ok");
  });
  it("hidden or unfocused frames are discarded, never counted as slow", () => {
    const d = createPerfDetector(); let t = run(d, 0, 4.2, 16.7); t = run(d, t, 40, 250, true); expect(d.snapshot().state).toBe("ok"); expect(d.snapshot().discarded).toBeGreaterThan(100);
  });
  it("a long pause (window occluded, machine asleep) is a pause, not slowness", () => {
    const d = createPerfDetector(); let t = run(d, 0, 4.2, 16.7);
    for (let k = 0; k < 5; k++) { t = run(d, t, 3, 16.7); t += 20000; d.frame(t); }
    expect(d.snapshot().state).toBe("ok");
  });
  it("pause() restarts the run so slow windows must be consecutive", () => {
    const d = createPerfDetector(); let t = run(d, 0, 4.2, 100); t = run(d, t, 5.1, 100); expect(d.snapshot().slowRun).toBe(1);
    d.pause(); t = run(d, t, 5.2, 16.7); expect(d.snapshot().slowRun).toBe(0); expect(d.snapshot().state).toBe("ok");
  });
  it("a loader that hit its cap lowers the bar to one slow window, a fast device with a cap hit still stays ok", () => {
    const slow = createPerfDetector(undefined, { capHit: true }); const t = run(slow, 0, 4.2, 100); run(slow, t, 5.2, 100); expect(slow.snapshot().state).toBe("slow");
    const fast = createPerfDetector(undefined, { capHit: true }); run(fast, 0, 30, 16.7); expect(fast.snapshot().state).toBe("ok");
  });
  it("intervals past the pause limit are discarded, so a 0.5 fps stream produces no verdict (it is a pause, not a measurement)", () => {
    const d = createPerfDetector(); run(d, 0, 4.2, 600); run(d, 4200, 40, 2000); expect(d.snapshot().state).toBe("ok");
  });
  it("a 1 fps stream (5 samples a window) does count as slow", () => {
    const d = createPerfDetector(); run(d, 0, 4.2, 600); run(d, 4200, 40, 1000); expect(d.snapshot().state).toBe("slow");
  });
});
