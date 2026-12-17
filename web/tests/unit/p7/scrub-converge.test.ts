// P7-SF: the displayed walk time converges to the scroll target after the scroll stops, continuously and monotonically.
// Bounds (owner decision via coordinator): lag up to 1 s settles within 1.5 s of the stop; any larger lag (up to a whole
// segment) settles within 2.5 s. "Settled" = within one frame at 24 fps for 0.25 s.
import { describe, expect, it } from "vitest";
import { ScrubController } from "@/lib/walk/scrub";

const FRAME = 1 / 24;

/** Sweeps from p0 to p1 over sweepSec (the scroll), then stops. Returns the lag at the stop (s), the seconds from the
 *  stop until settled, and whether the displayed time moved monotonically toward the target (no reversal > 1 frame). */
function catchUp(duration: number, beats: number[], p0: number, p1: number, sweepSec: number) {
  const c = new ScrubController({ duration, beats });
  c.reset({ duration, beats }, p0);
  let ms = 0;
  c.step(ms);
  const frames = Math.max(1, Math.round(sweepSec * 60));
  for (let i = 1; i <= frames; i++) {
    c.setProgress(p0 + (p1 - p0) * (i / frames));
    ms += 1000 / 60;
    c.step(ms);
  }
  const stopMs = ms;
  const lagAtStop = Math.abs(c.step(ms).time - p1 * duration);
  const target = c.stopTimes.reduce((best, s) => (Math.abs(s - p1 * duration) < Math.abs(best - p1 * duration) ? s : best), p1 * duration);
  const near = Math.abs(target - p1 * duration) <= 0.015 * duration ? target : p1 * duration;
  let run = 0;
  let firstOk = -1;
  let prev = c.step(ms).time;
  const dir = Math.sign(near - prev) || 1;
  let monotonic = true;
  for (let i = 0; i < 60 * 6; i++) {
    ms += 1000 / 60;
    const t = c.step(ms).time;
    if ((t - prev) * dir < -FRAME) monotonic = false; // moving away from the target by more than a frame
    prev = t;
    const ok = Math.abs(t - near) < FRAME;
    run = ok ? run + 1 : 0;
    if (run === 15) { firstOk = i - 14; break; }
  }
  return { lagAtStop: lagAtStop / 1, seconds: firstOk < 0 ? Infinity : (firstOk * 1000 / 60) / 1000, monotonic, stopMs };
}

describe("scrub catch-up bounds (P7-SF)", () => {
  it("lag up to 1 s settles within 1.5 s of the stop", () => {
    for (const [p0, p1, sw] of [[0.2, 0.25, 0.2], [0.2, 0.6, 0.1], [0.6, 0.2, 0.1], [0.1, 0.19, 0.05], [0.3, 0.4, 0.1]] as const) {
      const r = catchUp(13.25, [5], p0, p1, sw);
      expect(r.monotonic).toBe(true);
      if (r.lagAtStop <= 1) expect(r.seconds).toBeLessThanOrEqual(1.5);
      else expect(r.seconds).toBeLessThanOrEqual(2.5);
    }
  });
  it("a whole-segment jump (any lag) settles within 2.5 s and never reverses", () => {
    for (const [p0, p1] of [[0, 1], [1, 0], [0.9, 0.05]] as const) {
      const r = catchUp(10, [5], p0, p1, 0.05);
      expect(r.monotonic).toBe(true);
      expect(r.seconds).toBeLessThanOrEqual(2.5);
    }
  });
  it("a fast sweep that stops 1 s behind settles within 1.5 s", () => {
    // ~1 s of lag: 0.4 s sweep covering 0.1 of a 10 s clip = 1 s of film at 2.5 s/s
    const r = catchUp(10, [], 0.2, 0.3, 0.4);
    expect(r.monotonic).toBe(true);
    expect(r.seconds).toBeLessThanOrEqual(1.5);
  });
  it("fast whole-clip sweeps (0.1-0.4 s) settle within 2.5 s with and without beats", () => {
    for (const sw of [0.1, 0.2, 0.4]) {
      for (const beats of [[], [5]]) {
        const r = catchUp(13.25, beats, 0.0, 0.97, sw);
        expect(r.monotonic).toBe(true);
        expect(r.seconds).toBeLessThanOrEqual(2.5);
      }
    }
  });
  it("small moves keep the 2 s/s touch cap", () => {
    const c = new ScrubController({ duration: 10, beats: [] });
    c.reset({ duration: 10, beats: [] }, 0);
    let prev = c.step(0).time;
    c.setProgress(0.05);
    let maxStep = 0;
    let ms = 0;
    for (let i = 0; i < 60; i++) {
      ms += 1000 / 60;
      const t = c.step(ms).time;
      maxStep = Math.max(maxStep, Math.abs(t - prev));
      prev = t;
    }
    expect(maxStep).toBeLessThanOrEqual(2 / 60 + 1e-6);
  });
});
