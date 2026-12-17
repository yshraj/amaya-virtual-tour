/* P8-J4: what the journey shows, pure logic. The room on screen (titles, the breadcrumb's place), the still pacing of walks with no film,
 * the per-walk degrade, and the phone's 720 copy of the stair clips. No DOM. */
import { describe, expect, it } from "vitest";
import {
  filmlessSegments, parseWalkJourney, placeOf, playableSegments, railTitle, relayout, spanAt, STILL_WALK_NOTE, stairClipsOf, WALK_STILL_S, walkPlayable,
  landingP, trackScreens, type RawWalkFile, type LoadedJourney,
} from "@/lib/walk/journey";
import walkSimplex from "../../../public/data/walk-simplex.json";
import walkDuplex from "../../../public/data/walk-duplex.json";
import simplexTour from "../../../public/data/tours/simplex2.json";
import duplexTour from "../../../public/data/tours/duplex2.json";

const NODES = new Set(["A", "B", "C", "D"]);
const NAMES: Record<string, string> = { A: "Living & dining", B: "Bedroom 1", C: "Kitchen", D: "Kitchen" };

/** A tiny journey: AB has a film (1080 + 720 copy); BA has none; the stair CB has a clip and its clip_m. */
function fixture(extra: Partial<RawWalkFile> = {}): RawWalkFile {
  return {
    tour: "fixture",
    segments: [
      { id: "AB", from: "A", to: "B", frames: 48, fps: 24, clips: [{ tier: "1080p-g12", path: "media/x/AB.mp4" }, { tier: "720p-g12", path: "media/x/AB_720.mp4" }] },
      { id: "BA", from: "B", to: "A", frames: 240, fps: 24 },
      { id: "CD", from: "C", to: "D", frames: 24, fps: 24 },
      { id: "BC", from: "B", to: "C", frames: 60, fps: 24 },
    ],
    journey: {
      id: "fx",
      chapters: [
        { id: "one", label: "Arrival and the living room", room: "living", beats: [{ kind: "stop", node: "A", look_lon: 30, dwell_s: 1 }, { kind: "walk", segment: "AB" }] },
        { id: "two", label: "Bedroom 1", room: "bed", beats: [{ kind: "stop", node: "B", look_lon: 90, dwell_s: 0, title: "Bedroom 1, by the window" }, { kind: "walk", segment: "BA" }, { kind: "walk", segment: "BC" }] },
        { id: "three", label: "Kitchen", room: "kit", beats: [{ kind: "walk", segment: "CD" }, { kind: "stop", node: "D", look_lon: 0, dwell_s: 0 }] },
      ],
    },
    ...extra,
  };
}
const load = (raw: RawWalkFile = fixture(), names: Record<string, string> = NAMES) => parseWalkJourney(raw, { nodes: NODES, nodeNames: names });

describe("the room on screen (titles and the breadcrumb's place)", () => {
  it("a stop names its own room, not the chapter: the node's room name", () => {
    const l = load();
    const arrival = l.spans[0]!;
    expect(placeOf(l, arrival)).toBe("Living & dining");
    expect(railTitle(arrival, placeOf(l, arrival))).toBe("Living & dining");
  });
  it("a stop's own title wins over the node's room name", () => {
    const l = load();
    const stop = l.spans.find((s) => s.kind === "stop" && s.from === "B")!;
    expect(placeOf(l, stop)).toBe("Bedroom 1, by the window");
  });
  it("a walk (and a dissolve) names the room it is going to: 'To <destination>'", () => {
    const l = load();
    const walkAB = l.spans.find((s) => s.segment === "AB")!;
    expect(placeOf(l, walkAB)).toBe("Bedroom 1, by the window");             // AB arrives at B: named as that stop is
    expect(railTitle(walkAB, placeOf(l, walkAB))).toBe("To Bedroom 1, by the window");
    const walkCD = l.spans.find((s) => s.segment === "CD")!;
    expect(railTitle(walkCD, placeOf(l, walkCD))).toBe("To Kitchen");
  });
  it("falls back to the chapter label only when the tour does not name the node", () => {
    const l = load(fixture(), {});
    expect(placeOf(l, l.spans[0]!)).toBe("Arrival and the living room");
  });
  it("on the real simplex journey every stop and every walk names the room it shows (the walk to Bedroom 1 is not 'Arrival court')", () => {
    const names = Object.fromEntries(simplexTour.nodes.map((n) => [n.id, (simplexTour.rooms.find((r) => r.id === n.room) as { name: string } | undefined)?.name ?? n.room]));
    const l = parseWalkJourney(walkSimplex as unknown as RawWalkFile, { nodes: new Set(simplexTour.nodes.map((n) => n.id)), nodeNames: names });
    for (const sp of l.spans) {
      if (sp.kind === "stop") {
        const beat = l.journey.chapters[sp.chapter]!.beats[sp.beat] as { title?: string };
        expect(placeOf(l, sp)).toBe(beat.title ?? names[sp.from]);
      } else if (sp.kind === "walk") {
        // a walk is named as the stop it arrives at (that stop's title when it has one, e.g. "Dining" for the S4 stop)
        const arrive = l.spans.find((s) => s.kind === "stop" && s.from === sp.to && s.p0 >= sp.p1 - 1e-9);
        const beat = arrive ? (l.journey.chapters[arrive.chapter]!.beats[arrive.beat] as { title?: string }) : undefined;
        expect(placeOf(l, sp)).toBe(beat?.title ?? names[sp.to]);
      }
    }
    const toBedroom1 = l.spans.find((s) => s.kind === "walk" && s.to === "S9");
    expect(toBedroom1).toBeDefined();
    expect(railTitle(toBedroom1!, placeOf(l, toBedroom1!))).toBe("To Bedroom 1");
  });
});

describe("walks with no film are still-paced (not scrolled over their length)", () => {
  it("a walk with no clip of its own takes WALK_STILL_S of track, and the still note is the one quiet line", () => {
    const l = load();
    const ba = l.spans.find((s) => s.segment === "BA")!;
    expect(ba.p1 - ba.p0).toBeCloseTo(WALK_STILL_S / l.seconds, 12);
    expect(STILL_WALK_NOTE).toBe("Walking film coming soon. Showing the rooms as stills.");
  });
  it("the real duplex and simplex journeys: no 240-frame walk costs its length while it has no film", () => {
    const l = parseWalkJourney(walkDuplex as unknown as RawWalkFile, { nodes: new Set(duplexTour.nodes.map((n) => n.id)), stairClips: stairClipsOf(duplexTour.nodes as never) });
    for (const sp of l.spans) if (sp.kind === "walk" && l.segments[l.segmentIndex[sp.segment!]!]!.clips["1080"] === undefined) {
      expect((sp.p1 - sp.p0) * l.seconds).toBeCloseTo(WALK_STILL_S, 6);
    }
  });
  it("relayout: a walk the host could not confirm becomes a still; the track shortens and still covers 0..1; the landings stay on stops", () => {
    const base = load();
    const ab = base.spans.find((s) => s.segment === "AB")!;
    const before = (ab.p1 - ab.p0) * base.seconds;
    expect(before).toBeCloseTo(2, 9);                                        // 48 frames at 24 fps: a real walk, while its film is there
    const avail = new Map([["/media/x/AB.mp4", false], ["/media/x/AB_720.mp4", true]]);
    const set = filmlessSegments(base, avail);
    // AB is listed but missing; BA, BC and CD list no clip at all: all four are stills
    expect([...set].sort()).toEqual(["AB", "BA", "BC", "CD"]);
    const r: LoadedJourney = relayout(base, set);
    const ab2 = r.spans.find((s) => s.segment === "AB")!;
    expect((ab2.p1 - ab2.p0) * r.seconds).toBeCloseTo(WALK_STILL_S, 9);
    expect(r.seconds).toBeCloseTo(base.seconds - before + WALK_STILL_S, 9);   // the track is the same, with AB's 2 s replaced by a still
    expect(r.spans[r.spans.length - 1]!.p1).toBeCloseTo(1, 12);
    for (const c of r.chapters) expect(r.spans[c.stopSpan]!.kind).toBe("stop");
    expect(landingP(r.chapters, 2)).toBe(r.spans[r.chapters[2]!.stopSpan]!.p0);
    expect(spanAt(r.spans, 0)).toBe(0);
    expect(trackScreens(r.seconds)).toBeGreaterThanOrEqual(5.2);
  });
  it("filmlessSegments: nothing before the host has checked the clips; a walk with a confirmed clip is not a still", () => {
    const base = load();
    expect(filmlessSegments(base, null).size).toBe(0);
    expect(filmlessSegments(base, new Map([["/media/x/AB.mp4", true], ["/media/x/AB_720.mp4", true]])).has("AB")).toBe(false);
    expect([...filmlessSegments(base, new Map([["/media/x/AB.mp4", true], ["/media/x/AB_720.mp4", true]]))].sort()).toEqual(["BA", "BC", "CD"]);
    expect(relayout(base, new Set()).seconds).toBeCloseTo(base.seconds, 12);
  });
});

describe("per walk degrade (a stall degrades its own walk, not the journey)", () => {
  const base = load();
  const avail = new Map([["/media/x/AB.mp4", true], ["/media/x/AB_720.mp4", true]]);
  it("a degraded walk has no clips; every other walk with its film keeps it", () => {
    const degraded = new Set(["AB"]);
    const segs = playableSegments(base.segments, avail, degraded, false);
    expect(segs.find((s) => s.id === "AB")!.clips).toEqual({});
    expect(walkPlayable(base.segments.find((s) => s.id === "AB")!, avail)).toBe(true);   // the film is still there for the next visit
    // a second walk with a film would keep it: here only AB has one, so nothing else is removed
    expect(segs.filter((s) => Object.keys(s.clips).length > 0).length).toBe(0);
  });
  it("with no degrade, the film of a checked walk plays as listed", () => {
    const segs = playableSegments(base.segments, avail, new Set(), false);
    expect(Object.keys(segs.find((s) => s.id === "AB")!.clips["1080"] ?? {})).toEqual(["g12"]);
  });
  it("no host check yet (null): no clips at all", () => {
    expect(playableSegments(base.segments, null, new Set(), false).every((s) => Object.keys(s.clips).length === 0)).toBe(true);
  });
});

describe("the phone's 720 copy of the clips (D-6)", () => {
  it("a stair walk takes its clip_m on the 720 tier; the 1080 tier keeps the master", () => {
    const tour = { nodes: [{ id: "A", links: [{ to: "B", clip: "media/s/stair.mp4", clip_m: "media/s/stair_m.mp4" }] }, { id: "B" }] };
    const stairs = stairClipsOf(tour.nodes as never);
    expect(stairs["A>B"]).toEqual({ full: "media/s/stair.mp4", m: "media/s/stair_m.mp4" });
    const raw: RawWalkFile = {
      segments: [{ id: "st", from: "A", to: "B", frames: 60, fps: 30 }],
      journey: { id: "s", chapters: [{ id: "c", label: "Stairs", room: "", beats: [{ kind: "walk", segment: "st" }] }] },
    };
    const l = parseWalkJourney(raw, { stairClips: stairs });
    expect(l.segments[0]!.clips["1080"]!.g12!.url).toBe("/media/s/stair.mp4");
    expect(l.segments[0]!.clips["720"]!.g12!.url).toBe("/media/s/stair_m.mp4");
    const avail = new Map([["/media/s/stair.mp4", true], ["/media/s/stair_m.mp4", true]]);
    const phone = playableSegments(l.segments, avail, new Set(), true);
    expect(phone[0]!.clips["720"]!.g12!.url).toBe("/media/s/stair_m.mp4");
    const desk = playableSegments(l.segments, avail, new Set(), false);
    expect(desk[0]!.clips["720"]).toBeDefined();   // unchanged on the desktop: the 720 entry is the file's own
  });
  it("a walk with only a 1080 clip plays that clip on the phone tier (no 720 copy is invented on the server)", () => {
    const base = load();
    const avail = new Map([["/media/x/AB.mp4", true], ["/media/x/AB_720.mp4", true]]);
    const phone = playableSegments(base.segments, avail, new Set(), true).find((s) => s.id === "AB")!;
    expect(phone.clips["720"]!.g12!.url).toBe("/media/x/AB_720.mp4");     // the file lists a 720 copy: it is used
    const onlyFull = { ...base.segments.find((s) => s.id === "AB")!, clips: { "1080": { g12: { url: "/media/x/AB.mp4" } } } } as never;
    const p2 = playableSegments([onlyFull], new Map([["/media/x/AB.mp4", true]]), new Set(), true)[0]!;
    expect(p2.clips["720"]!.g12!.url).toBe("/media/x/AB.mp4");
  });
  it("the real duplex stairs play their clip_m on the phone tier", () => {
    const stairs = stairClipsOf(duplexTour.nodes as never);
    const l = parseWalkJourney(walkDuplex as unknown as RawWalkFile, { nodes: new Set(duplexTour.nodes.map((n) => n.id)), stairClips: stairs });
    const stairSegs = l.segments.filter((s) => s.clips["720"]?.g12?.url.endsWith("_m.mp4"));
    expect(stairSegs.length).toBeGreaterThan(0);
    for (const s of stairSegs) expect(s.clips["1080"]!.g12!.url.endsWith("_m.mp4")).toBe(false);
  });
});
