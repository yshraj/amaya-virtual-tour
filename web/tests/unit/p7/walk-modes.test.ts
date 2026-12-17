import { describe, expect, it } from "vitest";
import { chooseTier, degradeFor, percentile, SampleWindow, startMode, thresholdsFor, type HealthSnapshot } from "@/lib/walk/modes";
import { FrameTracker } from "@/lib/walk/metrics";

const healthy: HealthSnapshot = { seekP95Ms: 20, frameP95Ms: 17, seekSamples: 40, frameSamples: 40, failures: 0 };

describe("degradation ladder: native -> swipe -> dissolve", () => {
  const desk = thresholdsFor(false);
  const phone = thresholdsFor(true);

  it("healthy desktop stays put", () => {
    expect(degradeFor("native", healthy, desk)).toBeNull();
  });

  it("seek p95 over 50 ms (desktop) steps native down to swipe, with the reason", () => {
    const d = degradeFor("native", { ...healthy, seekP95Ms: 61 }, desk);
    expect(d?.to).toBe("swipe");
    expect(d?.reason).toContain("61 ms > 50 ms");
  });

  it("phone allows 100 ms before stepping down", () => {
    expect(degradeFor("native", { ...healthy, seekP95Ms: 80 }, phone)).toBeNull();
    expect(degradeFor("native", { ...healthy, seekP95Ms: 120 }, phone)?.to).toBe("swipe");
  });

  it("frame p95 over 33 ms steps down too", () => {
    expect(degradeFor("swipe", { ...healthy, frameP95Ms: 40 }, desk)?.to).toBe("dissolve");
  });

  it("dissolve is the bottom of the ladder", () => {
    expect(degradeFor("dissolve", { ...healthy, seekP95Ms: 999 }, desk)).toBeNull();
  });

  it("bitmap steps down to native first", () => {
    expect(degradeFor("bitmap", { ...healthy, seekP95Ms: 999 }, desk)?.to).toBe("native");
  });

  it("needs enough samples before a verdict", () => {
    expect(degradeFor("native", { ...healthy, seekSamples: 5, seekP95Ms: 999 }, desk)).toBeNull();
  });
});

describe("start mode and tier", () => {
  it("bitmap falls back to native without rVFC or createImageBitmap", () => {
    const r = startMode("bitmap", { rvfc: false, imageBitmap: true });
    expect(r.mode).toBe("native");
    expect(r.note).toMatch(/using native/);
    expect(startMode("bitmap", { rvfc: true, imageBitmap: true }).mode).toBe("bitmap");
  });

  it("Save-Data forces tier 720, including an explicit 1080 request", () => {
    expect(chooseTier(null, false)).toBe(1080);
    expect(chooseTier(null, true)).toBe(720);
    expect(chooseTier(1080, true)).toBe(720);
    expect(chooseTier(720, false)).toBe(720);
  });
});

describe("percentiles and sample window", () => {
  it("nearest-rank percentile", () => {
    const v = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(v, 95)).toBe(95);
    expect(percentile(v, 50)).toBe(50);
    expect(percentile([], 95)).toBeNull();
  });

  it("the sample window is bounded and keeps counting", () => {
    const w = new SampleWindow(10);
    for (let i = 0; i < 1000; i++) w.push(i);
    expect(w.values().length).toBe(10);
    expect(w.count).toBe(1000);
    expect(w.p(50)).toBeGreaterThan(990);
  });
});

describe("frame tracker", () => {
  it("counts long frames and dropped refresh intervals", () => {
    const f = new FrameTracker();
    let t = 0;
    f.tick(t);
    t += 16.7; f.tick(t); // normal
    t += 50; f.tick(t);   // 50 ms: long, about 2 dropped
    expect(f.stats.long).toBe(1);
    expect(f.stats.dropped).toBe(2);
    expect(f.stats.frames).toBe(2);
  });
});
