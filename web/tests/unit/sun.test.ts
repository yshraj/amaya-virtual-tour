import { describe, expect, it } from "vitest";
import { sunAt, sunForPreset, SUN_PRESETS } from "@/lib/data/sun";
import { PRESENTER_SCRIPT, presenterTotalMs } from "@/lib/presenter/script";

describe("W5 sun direction (an illustration at the equinox, 23 N)", () => {
  it("rises in the east, is south at midday, sets in the west", () => {
    expect(sunAt(6).az).toBeCloseTo(90, 0);
    expect(sunAt(12).az).toBeCloseTo(180, 0);
    expect(sunAt(18).az).toBeCloseTo(270, 0);
    expect(sunAt(12).alt).toBeCloseTo(67, 0);                 // 90 - 23
  });
  it("morning is east-south-east of the plan's frame, and dusk presets have no sun", () => {
    const m = sunForPreset("morning")!;
    expect(m.bearing).toBeGreaterThan(90); expect(m.bearing).toBeLessThan(110);
    expect(m.planHeading).toBeCloseTo(m.bearing - 13.64, 0);
    expect(sunForPreset("blue")).toBeNull(); expect(sunForPreset("night")).toBeNull();
    expect(SUN_PRESETS.length).toBe(6);
  });
});

describe("W6 presenter script", () => {
  it("is about 90 seconds, every step has a caption, and ids are unique", () => {
    expect(presenterTotalMs()).toBeGreaterThanOrEqual(85_000); expect(presenterTotalMs()).toBeLessThanOrEqual(95_000);
    expect(new Set(PRESENTER_SCRIPT.map((s) => s.id)).size).toBe(PRESENTER_SCRIPT.length);
    for (const s of PRESENTER_SCRIPT) expect(s.caption.length).toBeGreaterThan(5);
  });
  it("only ever shows the one home with a plan, a walk and a view", () => {
    for (const s of PRESENTER_SCRIPT) if (s.patch.unit) expect(s.patch.unit).toBe("B-1201");
  });
});
