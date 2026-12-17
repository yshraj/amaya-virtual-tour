import { describe, expect, it } from "vitest";
import {
  EMPTY_SELECTION, isOverlayShot, parentOf, parseSelection, sameLadderLevel, serializeSelection, stateFromUrl, urlQuery, type Selection,
} from "@/lib/state/store";

/*
 * P7-C3: the Back ladder as pure functions (state -> url, url -> state, parentOf). Ladder: Project > Tower > Floor > Home >
 * Walkthrough(room); plan, outlook, story and location are side trips from the Home. Round trips come first, then the parent chain.
 */

const home: Selection = { ...EMPTY_SELECTION, tower: "B", floor: 12, unit: "B-1201" };

describe("URL round trips (every ladder level)", () => {
  const levels: Selection[] = [
    EMPTY_SELECTION,
    { ...EMPTY_SELECTION, tower: "B" },
    { ...EMPTY_SELECTION, tower: "B", floor: 12 },
    home,
    { ...home, view: "plan" },
    { ...home, view: "outlook" },
    { ...home, view: "story" },
    { ...home, view: "location" },
    { ...home, view: "tour", room: "s2" },
    { ...home, view: "tour", room: "s7" },
    { ...home, view: "tour", room: "lower-double-height-living-room" },
    { ...home, shot: "H1d" },
    { ...home, shot: "TOP", light: "golden" },
  ];
  for (const sel of levels) {
    it(`parse(serialize(${JSON.stringify(sel)})) is the same selection`, () => {
      const qs = serializeSelection(sel);
      expect(parseSelection(qs)).toEqual(parseSelection(serializeSelection(parseSelection(qs))));
      expect(stateFromUrl(urlQuery(sel))).toEqual(parseSelection(serializeSelection(sel)));
    });
  }

  it("every room id of a walkthrough survives the deep link", () => {
    for (const room of ["s1", "s2", "s3", "s7", "s9", "kitchen", "lower-double-height-living-room", "a".repeat(48)]) {
      const sel = parseSelection(`tower=B&floor=12&unit=B-1201&view=tour&room=${room}`);
      expect(sel.room).toBe(room);
      expect(sel.view).toBe("tour");
    }
  });

  it("a room is dropped unless the view is the walkthrough", () => {
    expect(parseSelection("unit=B-1201&view=plan&room=s2").room).toBeNull();
    expect(parseSelection("unit=B-1201&room=BAD ROOM").room).toBeNull();
  });

  it("malformed values never throw and become null", () => {
    expect(parseSelection("tower=Z&floor=abc&unit=<x>&view=hack&shot=a-b")).toEqual(EMPTY_SELECTION);
  });
});

describe("parentOf (one ladder: Escape, in-app Back and the context line)", () => {
  it("walks Walkthrough > Plan > Home > Floor > Tower > Overview", () => {
    const chain: Selection[] = [{ ...home, view: "tour", room: "s2" }, { ...home, view: "plan" }, home, { ...home, unit: null }, { ...home, unit: null, floor: null }];
    const expectParents = [{ view: "plan", room: null }, { view: null, room: null }, { unit: null }, { floor: null }, { tower: null }];
    chain.forEach((sel, i) => expect(parentOf(sel)).toEqual(expectParents[i]));
    expect(parentOf({ ...EMPTY_SELECTION, tower: null })).toBeNull();
  });

  it("a plan side trip returns to the home; a walkthrough returns to the plan", () => {
    expect(parentOf({ ...home, view: "plan" })).toEqual({ view: null, room: null });
    expect(parentOf({ ...home, view: "tour", room: "s3" })).toEqual({ view: "plan", room: null });
  });

  it("outlook and story return to the plan when they were opened from it, otherwise to the home", () => {
    expect(parentOf({ ...home, view: "outlook" }, true)).toEqual({ view: "plan", room: null });
    expect(parentOf({ ...home, view: "outlook" }, false)).toEqual({ view: null, room: null });
    expect(parentOf({ ...home, view: "story" }, true)).toEqual({ view: "plan", room: null });
    expect(parentOf({ ...home, view: "story" })).toEqual({ view: null, room: null });
  });

  it("location returns to the images of the same home", () => {
    expect(parentOf({ ...home, view: "location" })).toEqual({ view: null });
  });
});

describe("ladder levels ignore camera, light and room", () => {
  it("a camera leg or a room change is the same level (it replaces, it does not push)", () => {
    expect(sameLadderLevel(home, { ...home, shot: "H1d" })).toBe(true);
    expect(sameLadderLevel({ ...home, view: "tour", room: "s2" }, { ...home, view: "tour", room: "s7" })).toBe(true);
    expect(sameLadderLevel(home, { ...home, light: "night" })).toBe(true);
  });
  it("a unit, a floor, a tower or a view change is a new level (it pushes)", () => {
    expect(sameLadderLevel(home, { ...home, unit: null })).toBe(false);
    expect(sameLadderLevel(home, { ...home, view: "plan" })).toBe(false);
  });
});

describe("the flags survive the URL under p7nav, and are not ladder keys", () => {
  it("urlQuery keeps the kept p7 and debug keys after the ladder keys", () => {
    expect(urlQuery(home, [["p7nav", "1"], ["p7ui", ""]])).toBe("tower=B&floor=12&unit=B-1201&p7nav=1&p7ui=");
  });
  it("the ladder parser ignores them", () => {
    expect(stateFromUrl("tower=B&p7nav=1&p7ui=")).toEqual(parseSelection("tower=B"));
  });
});

describe("overlay shots (the camera side trips move to)", () => {
  it("the plan's top views and the neighbourhood view are overlays; the heroes are rest views", () => {
    for (const id of ["TOP", "TOP_P", "TOPA", "TOPB_P", "NBHD", "NBHD_P"]) expect(isOverlayShot(id)).toBe(true);
    for (const id of ["H1d", "OL2", "W1", "SG", null]) expect(isOverlayShot(id)).toBe(false);
  });
});
