import { describe, expect, it } from "vitest";
import { parseSelection, serializeSelection, sanitizedSearch, EMPTY_SELECTION } from "@/lib/state/store";

describe("selection URL state (existing foundation)", () => {
  it("round-trips a full selection", () => {
    const sel = { ...EMPTY_SELECTION, tower: "B" as const, floor: 12, unit: "B-12-03", view: "location" as const, shot: "SGHWY", light: "night" as const };
    expect(parseSelection(serializeSelection(sel))).toEqual(sel);
  });
  it("drops malformed values instead of throwing", () => {
    expect(parseSelection("tower=Z&floor=abc&unit=<x>&view=hack")).toEqual(EMPTY_SELECTION);
  });
  it("keeps the project story view (N7) and the time-of-day presets (N6), and drops unknown presets", () => {
    expect(parseSelection("view=story")).toEqual({ ...EMPTY_SELECTION, view: "story" });
    expect(parseSelection("light=golden&shot=H1d")).toMatchObject({ light: "golden", shot: "H1d" });
    expect(parseSelection("light=noon").light).toBeNull();
    expect(serializeSelection({ ...EMPTY_SELECTION, view: "story", light: "blue" })).toBe("view=story&light=blue");
  });
  it("serialises the empty selection to an empty string", () => {
    expect(serializeSelection(EMPTY_SELECTION)).toBe("");
  });
});

describe("sanitizedSearch (AUD-14: invalid known keys leave the address, nothing else does)", () => {
  it("drops syntactically invalid tower / view / light / room (values that are not in the data, such as floor=99, are cleaned later by the app)", () => {
    expect(sanitizedSearch("tower=Z&view=bogus&light=midnight&room=x")).toBe("");
  });
  it("keeps valid state and unknown keys (flags, debug switches, walk=pano)", () => {
    expect(sanitizedSearch("tower=A&floor=15&unit=A-1503&p7nav=1&walk=pano&debug=1")).toBe("tower=A&floor=15&unit=A-1503&p7nav=1&walk=pano&debug=1");
  });
  it("keeps light=evening: the panorama walkthrough reads it from the address (regression found by tour2-evening)", () => {
    expect(sanitizedSearch("view=tour&tower=A&floor=15&unit=A-1503&room=s3&light=evening")).toContain("light=evening");
  });
});
