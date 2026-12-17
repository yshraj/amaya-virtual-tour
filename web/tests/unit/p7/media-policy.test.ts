import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { mediaIntentOnly } from "@/lib/media/policy";
import { clipKind, type MediaManifest } from "@/lib/media/manifest";

describe("P7-A3 media flag", () => {
  it("is on only with ?p7media (1, true or bare)", () => {
    expect(mediaIntentOnly("?p7media")).toBe(true);
    expect(mediaIntentOnly("?p7media=1")).toBe(true);
    expect(mediaIntentOnly("?p7media=true")).toBe(true);
    expect(mediaIntentOnly("?p7media=0")).toBe(false);
    expect(mediaIntentOnly("")).toBe(false);
  });
  it("is forced off by the master kill-switch ?p7=0", () => {
    expect(mediaIntentOnly("?p7=0&p7media")).toBe(false);
    expect(mediaIntentOnly("?p7media&p7=0")).toBe(false);
  });
});

describe("P7-A3 clip kinds", () => {
  it("classifies arrival, turn, location, gallery, aerial and walkthrough clips", () => {
    expect(clipKind("/media/arrive/L_arrive.mp4")).toBe("arrival");
    expect(clipKind("/media/orbit/L0_fwd.mp4")).toBe("turn");
    expect(clipKind("/media/fly/L_loc0_fwd.mp4")).toBe("location");
    expect(clipKind("/media/fly/L_BALC_fwd.mp4")).toBe("gallery");
    expect(clipKind("/media/aerial/approach.mp4")).toBe("aerial");
    expect(clipKind("/media/tour2/simplex/x.mp4")).toBe("walkthrough");
  });
});

describe("P7-A3 manifest (generated file)", () => {
  const m = JSON.parse(readFileSync(resolve(__dirname, "../../../public/data/media-manifest.json"), "utf8")) as MediaManifest;
  it("lists every clip with its kind matching the runtime rule", () => {
    expect(m.clips.length).toBeGreaterThan(0);
    for (const c of m.clips) expect(clipKind(c.path)).toBe(c.kind);
  });
  it("totals agree with the clip list", () => {
    expect(m.totals.clips.count).toBe(m.clips.length);
    expect(m.totals.clips.bytes).toBe(m.clips.reduce((n, c) => n + c.bytes, 0));
  });
});
