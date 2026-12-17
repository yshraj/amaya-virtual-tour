import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { arrivalReplayPlan, arrivalSetFor, atLandingView } from "@/lib/media/policy";

const landing = { mode: "hero", overlay: null, tower: null, unit: null, view: null, curStop: false, heroRole: true };

describe("P7-A3 replay plan", () => {
  it("plays the film, unless reduced motion asks for a short dissolve", () => {
    expect(arrivalReplayPlan(false)).toBe("film");
    expect(arrivalReplayPlan(true)).toBe("dissolve");
  });
});

describe("P7-A3 arrival clip set", () => {
  it("uses the portrait clip for portrait screens and the landscape clip otherwise", () => {
    expect(arrivalSetFor("portrait")).toBe("P");
    expect(arrivalSetFor("landscape")).toBe("L");
    expect(arrivalSetFor(null)).toBe("L");
    expect(arrivalSetFor(undefined)).toBe("L");
  });
});

describe("P7-A3 replay control visibility, against the shipped shots", () => {
  // The same condition Experience.tsx passes: curStop counts only a stop that is not the landing hero.
  const raw = JSON.parse(readFileSync(resolve(__dirname, "../../../public/data/shots.json"), "utf8"));
  const shots: { id: string; role: string; orientation: string; stop?: number }[] = raw.shots ?? raw;
  for (const o of ["landscape", "portrait"]) {
    it(`shows on the default ${o} landing (hero stop 0 is the landing, not a stop away from it)`, () => {
      const hero = shots.find((s) => s.role === "hero" && s.orientation === o)!;
      expect(hero.stop).toBe(0);
      const curStop = hero.stop !== undefined ? hero : undefined;
      expect(atLandingView({ ...landing, curStop: !!curStop && curStop.role !== "hero", heroRole: hero.role === "hero" })).toBe(true);
    });
    it(`hides on an orbit stop for ${o}`, () => {
      const orbit = shots.find((s) => s.role === "orbit" && s.orientation === o && s.stop !== undefined);
      if (!orbit) return;
      expect(atLandingView({ ...landing, curStop: !!orbit && orbit.role !== "hero", heroRole: false })).toBe(false);
    });
  }
  it("shows only on the plain landing view", () => {
    expect(atLandingView(landing)).toBe(true);
  });
  it("hides on any stage, selection, stop, overlay or non-hero still", () => {
    expect(atLandingView({ ...landing, mode: "location" })).toBe(false);
    expect(atLandingView({ ...landing, overlay: "plan" })).toBe(false);
    expect(atLandingView({ ...landing, tower: "B" })).toBe(false);
    expect(atLandingView({ ...landing, unit: { id: "B-1201" } })).toBe(false);
    expect(atLandingView({ ...landing, view: "story" })).toBe(false);
    expect(atLandingView({ ...landing, curStop: true })).toBe(false);
    expect(atLandingView({ ...landing, heroRole: false })).toBe(false);
  });
});
