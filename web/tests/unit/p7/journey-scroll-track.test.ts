// P8 interior audit (2026-12-02): a chapter jump lands on the span's first pixel; the browser's scrollTop read-back is a fraction of a
// pixel short and must not move the track into the span before (the rail said "To Kitchen" on the kitchen stop).
import { describe, expect, it } from "vitest";
import { chapterAt, localProgress, parseWalkJourney, spanAt, trackProgressFromScroll, SCROLL_NOISE_PX, type Span } from "@/lib/walk/journey";
import walkSimplex from "../../../public/data/walk-simplex.json";
import walkDuplex from "../../../public/data/walk-duplex.json";

describe("trackProgressFromScroll", () => {
  it("keeps the track when the read-back is sub-pixel short of the target", () => {
    const max = 40_000;
    const target = 0.5;
    const readBack = Math.floor(target * max) / max;   // rounded down by the browser
    expect(trackProgressFromScroll(readBack * max, max, target)).toBe(target);
  });
  it("follows a real move of more than the noise", () => {
    const max = 40_000;
    const v = trackProgressFromScroll(20_000 + SCROLL_NOISE_PX * 4, max, 0.5);
    expect(v).toBeCloseTo((20_000 + SCROLL_NOISE_PX * 4) / max, 9);
  });
  it("returns the current track when nothing can scroll", () => {
    expect(trackProgressFromScroll(0, 0, 0.3)).toBe(0.3);
  });
  it("clamps to the track", () => {
    expect(trackProgressFromScroll(-50, 1000, 0.4)).toBe(0);
    expect(trackProgressFromScroll(5000, 1000, 0.4)).toBe(1);
  });
});

describe("chapter landings survive the scroll read-back (real data)", () => {
  for (const [name, raw] of [["simplex", walkSimplex], ["duplex", walkDuplex]] as const) {
    it(`${name}: a read-back one pixel short of each chapter's stop stays on that stop`, () => {
      const loaded = parseWalkJourney(raw as never);
      const maxScroll = 50_000;
      loaded.chapters.forEach((c) => {
        const stopSpan = loaded.spans[c.stopSpan]!;
        expect(stopSpan.kind, `${c.id} landing is a stop`).toBe("stop");
        const readBack = Math.floor(c.p0 * maxScroll) / maxScroll;
        const p = trackProgressFromScroll(readBack * maxScroll, maxScroll, c.p0);
        const span: Span = loaded.spans[spanAt(loaded.spans, p)]!;
        expect(span.kind, `${c.id}`).toBe("stop");
        expect(localProgress(span, p)).toBeLessThan(1);
        expect(chapterAt(loaded.spans, p)).toBe(stopSpan.chapter);
      });
    });
  }
});
