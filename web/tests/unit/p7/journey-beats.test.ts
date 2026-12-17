/* P8-J1: the multi-beat journey, pure logic. Parsing, the one scroll track (stops, walks, dissolves between unconnected beats), chapter
 * lookup, the panorama decision for a span, and the fallback when clips are missing. No DOM. */
import { describe, expect, it } from "vitest";
import {
  chapterAt, clipUrls, DISSOLVE_S, STOP_DWELL_FACTOR, JourneyError, localProgress, nextChapter, panoFor, parseWalkJourney, spanAt, STOP_HOLD_S, stairClipsOf,
  WALK_STILL_S,
  walkPlayable, degradedSegments, type RawWalkFile, type Span,
} from "@/lib/walk/journey";
import walkSimplex from "../../../public/data/walk-simplex.json";
import walkDuplex from "../../../public/data/walk-duplex.json";
import duplexTour from "../../../public/data/tours/duplex2.json";

const NODES = new Set(["A", "B", "C", "D"]);
/** A small fixture: living (A) -> walk A->B -> bedroom 1 stop B -> walk B->A (back) -> stop A (dissolve to C?) */
function fixture(): RawWalkFile {
  return {
    tour: "fixture",
    vfov_deg: 50,
    segments: [
      { id: "AB", from: "A", to: "B", frames: 48, fps: 24, heading_start: 10, clips: [{ tier: "1080p-g12", path: "media/x/AB.mp4" }] },
      { id: "BA", from: "B", to: "A", frames: 24, fps: 24, heading_start: 200 },
      { id: "CD", from: "C", to: "D", frames: 24, fps: 24, heading_start: 0 },
    ],
    journey: {
      id: "fx",
      chapters: [
        { id: "one", label: "Living", room: "living", beats: [{ kind: "stop", node: "A", look_lon: 30, dwell_s: 1 }, { kind: "walk", segment: "AB" }] },
        { id: "two", label: "Bedroom", room: "bed", beats: [{ kind: "stop", node: "B", look_lon: 90, dwell_s: 0 }, { kind: "walk", segment: "BA" }] },
        // C does not connect to A: a dissolve from A to C before the walk
        { id: "three", label: "Kitchen", room: "kit", beats: [{ kind: "walk", segment: "CD" }, { kind: "stop", node: "D", look_lon: 0, dwell_s: 0 }] },
      ],
    },
  };
}

describe("parsing", () => {
  it("reads chapters, beats and the validated walk segments", () => {
    const l = parseWalkJourney(fixture(), { nodes: NODES });
    expect(l.journey.chapters.map((c) => c.label)).toEqual(["Living", "Bedroom", "Kitchen"]);
    expect(l.segments.map((s) => s.id)).toEqual(["AB", "BA", "CD"]);
    expect(l.segments[0]!.clips["1080"]!.g12!.url).toBe("/media/x/AB.mp4");
    expect(l.vfov).toBe(50);
  });
  it("rejects a file with no journey (the pilot fallback is taken by the caller)", () => {
    const { journey: _j0, ...simplexNoJourney } = walkSimplex as unknown as RawWalkFile & { journey?: unknown };   // the real simplex file now has one
    expect(() => parseWalkJourney(simplexNoJourney as unknown as RawWalkFile)).toThrow(JourneyError);
    const { journey: _journey, ...noJourney } = walkDuplex as unknown as RawWalkFile & { journey?: unknown };   // the real duplex file now has one
    expect(() => parseWalkJourney(noJourney as unknown as RawWalkFile)).toThrow(/no journey/);
  });
  it("rejects an unknown node, an unknown segment, a bad kind and duplicate chapters", () => {
    const f = fixture();
    (f.journey as { chapters: { beats: unknown[] }[] }).chapters[0]!.beats[0] = { kind: "stop", node: "Z", look_lon: 0 };
    expect(() => parseWalkJourney(f, { nodes: NODES })).toThrow(/no node Z/);
    const g = fixture();
    (g.journey as { chapters: { beats: unknown[] }[] }).chapters[1]!.beats[1] = { kind: "walk", segment: "nope" };
    expect(() => parseWalkJourney(g, { nodes: NODES })).toThrow(/no segment nope/);
    const h = fixture();
    (h.journey as { chapters: { beats: unknown[] }[] }).chapters[0]!.beats[0] = { kind: "jump", node: "A" };
    expect(() => parseWalkJourney(h, { nodes: NODES })).toThrow(/kind must be/);
    const k = fixture();
    (k.journey as { chapters: { id: string }[] }).chapters[1]!.id = "one";
    expect(() => parseWalkJourney(k, { nodes: NODES })).toThrow(/duplicate chapter/);
  });
});

describe("the one scroll track", () => {
  const l = parseWalkJourney(fixture(), { nodes: NODES });
  it("covers 0..1 without gaps, in beat order", () => {
    expect(l.spans[0]!.p0).toBe(0);
    expect(l.spans[l.spans.length - 1]!.p1).toBeCloseTo(1, 12);
    for (let i = 1; i < l.spans.length; i++) expect(l.spans[i]!.p0).toBeCloseTo(l.spans[i - 1]!.p1, 12);
  });
  it("inserts a dissolve only where the nodes do not connect (A ends, C starts)", () => {
    const kinds = l.spans.map((s) => s.kind);
    // stop A, walk A->B, stop B, walk B->A (connects to A? no: stop B is followed by walk B->A, which connects), then dissolve A -> C, walk C->D, stop D
    expect(kinds).toEqual(["stop", "walk", "stop", "walk", "dissolve", "walk", "stop"]);
    const d = l.spans[4]!;
    expect([d.from, d.to]).toEqual(["A", "C"]);
  });
  it("weights: a stop is STOP_HOLD_S plus its dwell, a walk with its film is its frames / fps, a walk with no film is WALK_STILL_S, a dissolve is DISSOLVE_S", () => {
    // AB has a clip (48 frames at 24 fps); BA and CD have none, so they are stills of WALK_STILL_S each (not their 1 s of frames)
    const stop = (dwell: number) => STOP_HOLD_S + STOP_DWELL_FACTOR * dwell;
    const total = stop(1) + 48 / 24 + stop(0) + WALK_STILL_S + DISSOLVE_S + WALK_STILL_S + stop(0);
    const w = (i: number) => (l.spans[i]!.p1 - l.spans[i]!.p0) * total;
    expect(w(0)).toBeCloseTo(stop(1), 9);             // stop A with 1 s dwell
    expect(w(1)).toBeCloseTo(2, 9);                   // walk AB, 48 frames at 24 fps
    expect(w(3)).toBeCloseTo(WALK_STILL_S, 9);        // walk BA: no film, a still
    expect(w(4)).toBeCloseTo(DISSOLVE_S, 9);
    expect(w(5)).toBeCloseTo(WALK_STILL_S, 9);        // walk CD: no film, a still
  });
  it("spanAt: the start is the first span, the end the last, a boundary belongs to the later span", () => {
    expect(spanAt(l.spans, 0)).toBe(0);
    expect(spanAt(l.spans, 1)).toBe(l.spans.length - 1);
    expect(spanAt(l.spans, l.spans[3]!.p0)).toBe(3);
    expect(spanAt(l.spans, l.spans[3]!.p0 - 1e-9)).toBe(2);
  });
  it("localProgress runs 0 -> 1 across a span", () => {
    const s: Span = l.spans[1]!;
    expect(localProgress(s, s.p0)).toBe(0);
    expect(localProgress(s, s.p1)).toBe(1);
    expect(localProgress(s, (s.p0 + s.p1) / 2)).toBeCloseTo(0.5, 12);
  });
});

describe("chapters", () => {
  const l = parseWalkJourney(fixture(), { nodes: NODES });
  it("each chapter starts at its first beat's span (the chapter chip jumps there)", () => {
    expect(l.chapters.map((c) => c.firstSpan)).toEqual([0, 2, 5]);
    expect(l.chapters[1]!.p0).toBe(l.spans[2]!.p0);
    expect(chapterAt(l.spans, l.chapters[2]!.p0)).toBe(2);
  });
  it("the chapter at a progress is the chapter of its span; next names the next chapter, none on the last", () => {
    expect(chapterAt(l.spans, 0.01)).toBe(0);
    expect(nextChapter(l.chapters, 0)).toBe(1);
    expect(nextChapter(l.chapters, 1)).toBe(2);
    expect(nextChapter(l.chapters, 2)).toBeNull();
  });
});

describe("the panorama for a span", () => {
  const l = parseWalkJourney(fixture(), { nodes: NODES });
  const walkAB = l.spans[1]!;
  const dissolve = l.spans[4]!;
  it("a stop jumps to its node at its look", () => {
    expect(panoFor(l.spans[0]!, 0.5, false)).toEqual({ node: "A", how: "jump", lon: 30 });
  });
  it("a walk with its film holds the panorama on its start node", () => {
    expect(panoFor(walkAB, 0.7, true)).toEqual({ node: "A", how: "hold", lon: 10 });
  });
  it("a walk without film (degraded) cross-fades from its start to its end at the middle", () => {
    expect(panoFor(walkAB, 0.2, false)).toMatchObject({ node: "A", how: "jump" });
    expect(panoFor(walkAB, 0.6, false)).toMatchObject({ node: "B", how: "fade" });
  });
  it("a dissolve between unconnected beats cross-fades at its middle", () => {
    expect(panoFor(dissolve, 0.3, true)).toMatchObject({ node: "A", how: "jump" });
    expect(panoFor(dissolve, 0.5, true)).toMatchObject({ node: "C", how: "fade" });
  });
});

describe("clips and fallback", () => {
  it("a walk is playable only with a listed clip the host has confirmed", () => {
    const l = parseWalkJourney(fixture(), { nodes: NODES });
    const ab = l.segments.find((s) => s.id === "AB")!;
    const ba = l.segments.find((s) => s.id === "BA")!;
    expect(walkPlayable(ba, new Map())).toBe(false);                            // no clip at all
    expect(walkPlayable(ab, null)).toBe(false);                                 // not checked yet: dissolve until it is
    expect(walkPlayable(ab, new Map([["/media/x/AB.mp4", false]]))).toBe(false);// listed but missing
    expect(walkPlayable(ab, new Map([["/media/x/AB.mp4", true]]))).toBe(true);
    expect(clipUrls(l)).toEqual(["/media/x/AB.mp4"]);
    expect(degradedSegments(l, new Map([["/media/x/AB.mp4", true]])).sort()).toEqual(["BA", "CD"]);
  });
  it("a stair walk with no clips of its own borrows its tour link's stair clip", () => {
    const stairs = stairClipsOf(duplexTour.nodes as never);
    expect(Object.keys(stairs).length).toBeGreaterThan(0);
    const [key, clip] = Object.entries(stairs)[0]!;
    const [from, to] = key.split(">");
    const raw: RawWalkFile = {
      segments: [{ id: "stair", from: from!, to: to!, frames: 60, fps: 30 }],
      journey: { id: "s", chapters: [{ id: "c", label: "Stairs", room: "", beats: [{ kind: "walk", segment: "stair" }] }] },
    };
    const l = parseWalkJourney(raw, { stairClips: stairs });
    expect(l.segments[0]!.clips["1080"]!.g12!.url).toBe(`/${clip.full}`);
    expect(l.spans[0]!.kind).toBe("walk");
  });
});

import { railPosition, standLon, tickPosition, trackScreens, STAND_TURN_S, TRACK_SECONDS_PER_SCREEN } from "@/lib/walk/journey";
describe("chapter rail", () => {
  const l = parseWalkJourney(fixture(), { nodes: NODES });
  it("ticks are evenly spaced; the rail is at a tick when the track is at its chapter start", () => {
    expect(tickPosition(0, 3)).toBe(0);
    expect(tickPosition(2, 3)).toBe(1);
    for (let i = 0; i < l.chapters.length; i++) expect(railPosition(l.chapters, l.chapters[i]!.p0)).toBeCloseTo(tickPosition(i, 3), 12);
    expect(railPosition(l.chapters, 1)).toBeCloseTo(1, 12);
  });
  it("the rail moves monotonically with the track", () => {
    let prev = -1;
    for (let i = 0; i <= 200; i++) { const x = railPosition(l.chapters, i / 200); expect(x).toBeGreaterThanOrEqual(prev - 1e-12); prev = x; }
  });
});

describe("track pacing and the stop handover", () => {
  it("screens = seconds / TRACK_SECONDS_PER_SCREEN, inside the bounds", () => {
    expect(trackScreens(TRACK_SECONDS_PER_SCREEN * 20)).toBeCloseTo(20, 9);
    expect(trackScreens(1)).toBe(5.2);
    expect(trackScreens(10_000)).toBe(60);
  });
  it("a stop turns from the walk before it to its look, holds, and turns to the walk after it, within its hold", () => {
    const l = parseWalkJourney(fixture(), { nodes: NODES });
    // the fixture: stop A (look 30) is first, then walk AB (heading 10 -> end ?), stop B (look 90) after walk AB ...
    const stop = l.spans.find((s) => s.kind === "stop" && s.from === "B")!;
    expect(stop.lonIn).toBe(l.spans.find((s) => s.segment === "AB")!.lonEnd);
    const dur = 3;
    expect(standLon(stop, dur, 0)).toBeCloseTo(stop.lonIn!, 9);
    expect(standLon(stop, dur, dur / 2)).toBeCloseTo(stop.lon, 9);
    // a stop with no walk before it does not turn on entry
    const first = l.spans[0]!;
    expect(first.lonIn).toBeNull();
    expect(standLon(first, 3, 0)).toBe(first.lon);
  });
  it("the turn is never a snap: per 1/200 of a stop the look moves by at most the turnEase peak of its window", () => {
    const l = parseWalkJourney(fixture(), { nodes: NODES });
    const stop = l.spans.find((s) => s.kind === "stop" && s.from === "B")!;
    const dur = 3;
    // the larger of the two turns (entry from the walk before, exit to the walk after), each over its own window, at turnEase peak 4/3
    const win = Math.min(STAND_TURN_S, 0.4 * dur);
    const deltas = [Math.abs(stop.lon - stop.lonIn!), Math.abs(stop.lonOut! - stop.lon)];
    const maxStep = (Math.max(...deltas) * (4 / 3)) / win * (dur / 200) + 1e-6;
    let prev = standLon(stop, dur, 0);
    for (let i = 1; i <= 200; i++) {
      const cur = standLon(stop, dur, (dur * i) / 200);
      expect(Math.abs(cur - prev)).toBeLessThanOrEqual(maxStep);
      prev = cur;
    }
  });
});

import simplexTour from "../../../public/data/tours/simplex2.json";
import { nodeIdsOf } from "./journey-helpers";
describe("real data: track length and the stop handover", () => {
  it("the simplex journey (walk-simplex.json) lands in 15-36 screens, never above 60 (Sprint 2026-12-04: the 8 walk films are in; measured 34.6 screens)", () => {
    const raw = walkSimplex as unknown as RawWalkFile;
    const l = parseWalkJourney(raw, { nodes: nodeIdsOf(simplexTour), stairClips: stairClipsOf(simplexTour.nodes as never) });
    const screens = trackScreens(l.seconds);
    expect(screens).toBeGreaterThanOrEqual(15);
    expect(screens).toBeLessThanOrEqual(36);   // measured 34.6; a regression adds screens
    // the arrival stop turns to the first walk's heading (S0-S1 starts at 79.34 deg; the arrival look is 30)
    const arrival = l.spans[0]!;
    expect(arrival.kind).toBe("stop");
    // the heading is read from the walk file (re-yawed 2026-12-02), not pinned to a number
    expect(Number.isFinite(arrival.lonOut!)).toBe(true);
    expect(standLon(arrival, (arrival.p1 - arrival.p0) * l.seconds, (arrival.p1 - arrival.p0) * l.seconds)).toBeCloseTo(arrival.lonOut!, 1);
  });
  it("the duplex journey (walk-duplex.json, schema stop/walk) parses and its track lands in 15-48 screens (10 films in; measured 45.4)", () => {
    const l = parseWalkJourney(walkDuplex as unknown as RawWalkFile, { nodes: nodeIdsOf(duplexTour) });
    const screens = trackScreens(l.seconds);
    expect(screens).toBeGreaterThanOrEqual(15);
    expect(screens).toBeLessThanOrEqual(48);   // measured 45.4
    expect(l.spans[0]!.kind).toBe("stop");
  });
});

import { landingP, railTitle } from "@/lib/walk/journey";
describe("chapter landing and the title on screen", () => {
  const l = parseWalkJourney(fixture(), { nodes: NODES });
  it("a chapter lands on its STOP, not on its walk (the kitchen lands on its stop after the walk in)", () => {
    expect(l.chapters.map((c) => c.stopSpan)).toEqual([0, 2, 6]);
    expect(l.spans[l.chapters[2]!.stopSpan]!.kind).toBe("stop");
    expect(l.spans[l.chapters[2]!.stopSpan]!.from).toBe("D");
    expect(l.chapters[2]!.p0).toBe(l.spans[6]!.p0);
    expect(l.chapters[2]!.firstSpan).toBe(5);
  });
  it("landing a chapter on p puts the walk into the chapter before its stop; the title names the room on screen", () => {
    const at = spanAt(l.spans, landingP(l.chapters, 2));
    expect(l.spans[at]!.kind).toBe("stop");
    expect(railTitle(l.spans[at]!, "Kitchen")).toBe("Kitchen");
    expect(railTitle(l.spans[5]!, "Kitchen")).toBe("To Kitchen");
  });
  it("the real simplex journey opens on its arrival stop", () => {
    const raw = walkSimplex as unknown as RawWalkFile;
    const r = parseWalkJourney(raw, { nodes: nodeIdsOf(simplexTour) });
    expect(r.spans[0]!.kind).toBe("stop");
    expect(r.chapters[0]!.p0).toBe(0);
  });
});
