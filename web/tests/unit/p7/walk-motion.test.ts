import { describe, expect, it } from "vitest";
import { BeatSnapper, FlingGate, keyProgress, progressFromScroll, progressToTime, smoothDamp, stopsOf } from "@/lib/walk/motion";
import { ScrubController } from "@/lib/walk/scrub";

describe("progress -> time", () => {
  it("maps the sticky track to 0..1 and clamps outside it", () => {
    // track 400px tall at top 1000, viewport 800: span 400-800 < 0 -> 0
    expect(progressFromScroll(1000, 1000, 2400, 800)).toBe(0);
    expect(progressFromScroll(1000 + 800, 1000, 2400, 800)).toBeCloseTo(0.5, 6);
    expect(progressFromScroll(99999, 1000, 2400, 800)).toBe(1);
    expect(progressFromScroll(0, 1000, 2400, 800)).toBe(0);
  });

  it("maps segment progress linearly to seconds and clamps", () => {
    expect(progressToTime(0, 10)).toBe(0);
    expect(progressToTime(0.25, 10)).toBeCloseTo(2.5, 9);
    expect(progressToTime(1, 10)).toBe(10);
    expect(progressToTime(2, 10)).toBe(10);
    expect(progressToTime(-1, 10)).toBe(0);
  });

  it("always includes 0 and the duration as stops, sorted and unique", () => {
    expect(stopsOf([4, 2, 2, 12], 10)).toEqual([0, 2, 4, 10]);
  });
});

describe("smoothing (critically damped)", () => {
  it("converges to the target without overshoot", () => {
    let s = { value: 0, velocity: 0 };
    let max = -Infinity;
    for (let i = 0; i < 240; i++) {
      s = smoothDamp(s, 5, 1 / 60, 0.15, 100);
      max = Math.max(max, s.value);
    }
    expect(s.value).toBeCloseTo(5, 3);
    expect(max).toBeLessThanOrEqual(5 + 1e-9);
  });

  it("caps speed (touch momentum: about 2 s of film per second)", () => {
    let s = { value: 0, velocity: 0 };
    let peak = 0;
    for (let i = 0; i < 60; i++) {
      s = smoothDamp(s, 1000, 1 / 60, 0.15, 2);
      peak = Math.max(peak, Math.abs(s.velocity));
    }
    expect(peak).toBeLessThanOrEqual(2 + 1e-9);
  });

  it("reverses cleanly when the target goes back", () => {
    let s = { value: 0, velocity: 0 };
    for (let i = 0; i < 400; i++) s = smoothDamp(s, 8, 1 / 60, 0.15, 2);
    const before = s.value;
    for (let i = 0; i < 400; i++) s = smoothDamp(s, 3, 1 / 60, 0.15, 2);
    expect(before).toBeGreaterThan(7.9);
    expect(s.value).toBeCloseTo(3, 2);
  });
});

describe("fling clamp (one beat per fling)", () => {
  it("does not pass the next beat during a fast gesture", () => {
    const gate = new FlingGate([0, 2, 4, 10], 4, 350);
    // fast scroll starts at 0.5 s; raw target flies to 9 s in the same gesture
    expect(gate.clamp(9, 0.5, 20, 1000)).toBe(2);
    expect(gate.clamp(9, 1.0, 20, 1050)).toBe(2);
  });

  it("releases after the gesture goes idle", () => {
    const gate = new FlingGate([0, 2, 4, 10], 4, 350);
    gate.clamp(9, 0.5, 20, 1000);
    expect(gate.clamp(9, 2, 0, 1500)).toBe(9);
  });

  it("slow scrolling is never clamped", () => {
    const gate = new FlingGate([0, 2, 4, 10], 4, 350);
    expect(gate.clamp(9, 0.5, 0.5, 1000)).toBe(9);
  });

  it("clamps reverse flings to the previous beat", () => {
    const gate = new FlingGate([0, 2, 4, 10], 4, 350);
    expect(gate.clamp(0.2, 5, -20, 1000)).toBe(4);
  });
});

describe("beat snapping", () => {
  it("snaps after a dwell near a stop and releases when moving away", () => {
    const snap = new BeatSnapper([0, 4, 10], 0.15, 300);
    expect(snap.update(4.05, 0, 0)).toBeNull(); // not dwelt yet
    expect(snap.update(4.05, 0, 200)).toBeNull();
    expect(snap.update(4.05, 0, 320)).toBe(4);
    expect(snap.update(7, 0, 400)).toBeNull(); // moved away
  });

  it("does not snap while moving", () => {
    const snap = new BeatSnapper([0, 4], 0.15, 300);
    expect(snap.update(4.05, 1, 0)).toBeNull();
    expect(snap.update(4.05, 1, 400)).toBeNull();
  });
});

describe("keyboard", () => {
  it("arrows step, page keys jump between beats, home/end go to the ends", () => {
    const stops = [0, 0.25, 0.6, 1];
    expect(keyProgress("ArrowRight", 0.5, stops, 0.02)).toBeCloseTo(0.52, 9);
    expect(keyProgress("ArrowLeft", 0.01, stops, 0.02)).toBe(0);
    expect(keyProgress("PageDown", 0.3, stops)).toBe(0.6);
    expect(keyProgress("PageUp", 0.3, stops)).toBe(0.25);
    expect(keyProgress("Home", 0.7, stops)).toBe(0);
    expect(keyProgress("End", 0.2, stops)).toBe(1);
    expect(keyProgress("a", 0.2, stops)).toBeNull();
  });
});

describe("ScrubController", () => {
  it("follows progress forward and backward with no jump larger than the speed cap", () => {
    const c = new ScrubController({ duration: 10, beats: [5] });
    let t = 0;
    let now = 0;
    c.setProgress(0.8);
    let prev = 0;
    for (let i = 0; i < 400; i++) {
      now += 1000 / 60;
      const tick = c.step(now);
      // P7-SF: the speed cap is 2 s/s, lifted to lag / 0.8 s for large lags so a settled walk converges in bounded time.
      // The largest lag in this test is 8 s, so the cap here is at most 10 s/s.
      expect(Math.abs(tick.time - prev)).toBeLessThanOrEqual(Math.max(2, 8 / 0.8) * (1 / 60) + 1e-9);
      prev = tick.time;
      t = tick.time;
    }
    expect(t).toBeCloseTo(8, 1);
    c.setProgress(0.2);
    // reverse: the fling gate holds the first beat (5 s) for the short gesture, then the time settles at 2 s
    for (let i = 0; i < 300; i++) { now += 1000 / 60; c.step(now); }
    const back = c.step((now += 1000 / 60));
    expect(back.time).toBeCloseTo(2, 1);
    expect(back.direction).toBe(0);
  });

  it("reduced motion: no scrubbing, the time only takes the nearest stop", () => {
    const c = new ScrubController({ duration: 10, beats: [5], reduced: true });
    c.setProgress(0.1); // raw 1 s, nearest stop 0
    expect(c.step(0).time).toBe(0);
    c.setProgress(0.6); // raw 6 s, nearest stop 5
    const t = c.step(16);
    expect(t.time).toBe(5);
    expect(t.moving).toBe(false);
    expect(t.atStop).toBe(5);
  });

  it("reset starts a new segment from a given progress without carrying state over", () => {
    const c = new ScrubController({ duration: 10 });
    c.setProgress(1);
    for (let i = 0; i < 60; i++) c.step(i * 16);
    c.reset({ duration: 4 }, 0);
    expect(c.step(2000).time).toBeCloseTo(0, 6);
  });
});
