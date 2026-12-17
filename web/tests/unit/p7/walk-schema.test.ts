import { describe, expect, it } from "vitest";
import { parseWalkManifest, pickClip, WalkSchemaError } from "@/lib/walk/schema";

const seg = (over: Record<string, unknown> = {}) => ({
  id: "s1", from: "S0", to: "S1", frames: 240, fps: 24,
  clips: { "1080": { g6: { url: "/media/walk_p7/dev/a-1080-g6.mp4", bytes: 1000 } }, "720": { g6: "/media/walk_p7/dev/a-720-g6.mp4" } },
  beats: [0, { t: 5, label: "living" }, 10],
  dissolve: "dissolve",
  ...over,
});

describe("walk manifest schema", () => {
  it("parses a valid manifest, derives duration, normalises beats and accepts string or object clips", () => {
    const m = parseWalkManifest({ tour: "simplex", segments: [seg()] });
    const s = m.segments[0]!;
    expect(s.duration).toBeCloseTo(10, 9);
    expect(s.beats.map((b) => b.t)).toEqual([0, 5, 10]);
    expect(s.beats[1]!.label).toBe("living");
    expect(pickClip(s, 720, "g6")?.url).toContain("720-g6");
    expect(pickClip(s, 1080, "g6")?.bytes).toBe(1000);
  });

  it("ignores extra fields the interior lane may add", () => {
    const m = parseWalkManifest({ tour: "simplex", version: 9, notes: "x", segments: [seg({ extra: { a: 1 }, length_m: 4.8, headings: [90] })] });
    expect(m.segments[0]!.length_m).toBe(4.8);
    expect(m.segments[0]!.headings).toEqual([90]);
  });

  it("gives a clear error with the failing path", () => {
    expect(() => parseWalkManifest({ tour: "t", segments: [seg({ fps: 0 })] })).toThrow(WalkSchemaError);
    try {
      parseWalkManifest({ tour: "t", segments: [seg({ clips: { "1080": { g12: 5 } } })] });
      throw new Error("expected a throw");
    } catch (e) {
      expect(e).toBeInstanceOf(WalkSchemaError);
      expect((e as WalkSchemaError).path).toBe("$.segments[0].clips.1080.g12");
    }
  });

  it("rejects a duration that does not match frames / fps", () => {
    expect(() => parseWalkManifest({ tour: "t", segments: [seg({ duration: 3 })] })).toThrow(/does not match/);
  });

  it("rejects beats outside the segment and duplicate ids", () => {
    expect(() => parseWalkManifest({ tour: "t", segments: [seg({ beats: [11] })] })).toThrow(/outside/);
    expect(() => parseWalkManifest({ tour: "t", segments: [seg(), seg()] })).toThrow(/duplicate/);
  });

  it("rejects unknown tiers and gops", () => {
    expect(() => parseWalkManifest({ tour: "t", segments: [seg({ clips: { "480": {} } })] })).toThrow(/tier/);
    expect(() => parseWalkManifest({ tour: "t", segments: [seg({ clips: { "720": { g3: "x" } } })] })).toThrow(/gop/);
  });

  it("returns null for a missing tier/gop (the caller degrades)", () => {
    const s = parseWalkManifest({ tour: "t", segments: [seg()] }).segments[0]!;
    expect(pickClip(s, 720, "intra")).toBeNull();
  });
});
