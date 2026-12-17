// P8-J1: the multi-beat journey (walk-<home>.json `journey`). Pure: parsing, the scroll layout, chapters and the panorama decision. No DOM.
//
// Data: journey = { id, chapters: [{ id, label, room, beats: [ {kind:"stop", node, look_lon, dwell_s} | {kind:"walk", segment} ] }] }.
// Layout: one scroll track over every beat, in order. A stop holds its panorama (STOP_HOLD_S + dwell_s of track). A walk scrubs its clip
// (frames / fps of track). Where the previous beat ends at a node the next one does not start at, a match-cut DISSOLVE (DISSOLVE_S) sits
// between them. A walk whose clips are missing is shown as a panorama dissolve between its two nodes (decided by the host, see panoFor).
import { parseWalkManifest, type WalkSegment } from "./schema";
import { turnEase, wrapDeg } from "@/lib/tour2/glide";

/** Track seconds held by a stop before its dwell (plus STOP_DWELL_FACTOR of its dwell_s). Target pacing: docs/amaya-p8/interior/JOURNEY_WEB.md. */
export const STOP_HOLD_S = 0.8;
export const STOP_DWELL_FACTOR = 0.5;
/** Track seconds per screen of the scroll track: walks read at about 2.8 s a screen. */
export const TRACK_SECONDS_PER_SCREEN = 2.8;
/** Track height bounds in screens (the sticky stage is one screen). */
export const TRACK_MIN_SCREENS = 5.2;
export const TRACK_MAX_SCREENS = 60;
/** The longest the look turns at a stop's start or end (track seconds); a stop is never turned for longer than 40 % of its hold. */
export const STAND_TURN_S = 0.6;
/** Track seconds of a dissolve between two beats whose nodes do not connect. */
export const DISSOLVE_S = 0.8;
/** Track seconds of a walk with no film (its clips are not there): a short cross-fade, not the length of the walk (the still is not scrolled). */
export const WALK_STILL_S = 2.4;
/** The one quiet line in the caption slot while a walk has no film (design system voice; never a spinner). */
export const STILL_WALK_NOTE = "Walking film coming soon. Showing the rooms as stills.";

export type JourneyBeat =
  | { kind: "stop"; node: string; look_lon: number; dwell_s: number; title?: string }
  | { kind: "walk"; segment: string };
export interface JourneyChapter { id: string; label: string; room: string; beats: JourneyBeat[] }
export interface Journey { id: string; chapters: JourneyChapter[] }

export class JourneyError extends Error {}

/** A span of the track: a stop, a walk, or the dissolve between two beats. p0..p1 are track progress (0..1). */
export interface Span {
  kind: "stop" | "walk" | "dissolve";
  chapter: number;
  /** index of the beat in its chapter (-1 for a dissolve) */
  beat: number;
  p0: number;
  p1: number;
  /** the panorama node at the start and at the end of the span (equal for a stop) */
  from: string;
  to: string;
  /** the walk's segment id (walk spans only) */
  segment: string | null;
  /** the look heading of the span (a stop's look_lon; a walk's heading_start; a dissolve's incoming look) */
  lon: number;
  /** a walk's heading at its end (its heading_end); the span's own lon otherwise */
  lonEnd: number;
  /** a stop only: the walk heading the look turns from when the stop is entered after a walk, and the walk heading it turns to before one */
  lonIn: number | null;
  lonOut: number | null;
}

/**
 * A chapter's landing: the track progress a chapter jump lands on, which is its STOP (the room itself, at its look), not its walk. `firstSpan`
 * is the chapter's first beat (its walk, when it starts with one); `stopSpan` is its first stop; `p0` is the landing (the stop's start).
 */
export interface ChapterInfo { id: string; label: string; room: string; firstSpan: number; stopSpan: number; p0: number }

/** Everything the journey view needs, read from one data file. */
export interface LoadedJourney {
  id: string;
  journey: Journey;
  spans: Span[];
  chapters: ChapterInfo[];
  /** the walk segments of the journey, validated; clips as the file lists them (a stair walk may borrow its tour link's clip) */
  segments: WalkSegment[];
  /** segment id -> index in `segments` */
  segmentIndex: Record<string, number>;
  /** vertical field of view of the recorded walk (degrees) */
  vfov: number;
  /** total track length in seconds (stops, walks and dissolves) */
  seconds: number;
  /** node id -> the buyer name of its room (a stop's title and a walk's destination are read from here) */
  nodeNames: Record<string, string>;
  /** segment id -> its timing as the file gives it (relayout adds the walks that have no film) */
  timing: Map<string, SegmentTiming>;
}

/** The walk file as the journey reads it. Extra fields are ignored. */
export interface RawWalkFile {
  tour?: string;
  vfov_deg?: number;
  segments?: RawJourneySegment[];
  journey?: unknown;
}
export interface RawJourneySegment {
  id: string; from: string; to: string; frames: number; fps: number;
  heading_start?: number;
  heading_end?: number;
  clips?: { tier: string; path: string }[];
}
/** The tour links that carry a stair clip, keyed "from>to" (a stair walk with no clips of its own plays this clip). */
export type StairClips = Record<string, { full: string; m?: string }>;

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, what: string): string => {
  if (typeof v !== "string" || v.length === 0) throw new JourneyError(`${what}: expected a non-empty string`);
  return v;
};

/** Clips as walk-<home>.json lists them: tier "1080p-g12" -> { tier: 1080, gop: "g12" }. Unknown tiers are rejected by the schema. */
function clipsOf(list: RawJourneySegment["clips"], stair: { full: string; m?: string } | undefined): Record<string, Record<string, { url: string }>> {
  const out: Record<string, Record<string, { url: string }>> = {};
  // a clip list is an array; a missing or object-shaped entry (the file has none) means no clip of its own, never a throw
  for (const c of Array.isArray(list) ? list : []) {
    const m = /^(\d+)p-g(\d+)$/.exec(c.tier);
    if (!m) throw new JourneyError(`clip tier "${c.tier}" is not <height>p-g<gop>`);
    (out[m[1]!] ??= {})[`g${m[2]}`] = { url: `/${c.path}` };
  }
  if (Object.keys(out).length === 0 && stair) {
    // a stair link's own clip (duplex): the 1080 master, and its 720 copy (clip_m) for phones, through the same scrub player
    out["1080"] = { g12: { url: `/${stair.full}` } };
    out["720"] = { g12: { url: `/${stair.m ?? stair.full}` } };
  }
  return out;
}

/**
 * Parses the journey of a walk file. Throws JourneyError with the first problem. `nodes` (the tour's node ids), when given, is checked
 * against every stop and walk endpoint. `stairClips` maps a tour link "from>to" to its stair clip (and its 720 copy). `nodeNames` maps a
 * node to its room's buyer name (the title on screen).
 */
export function parseWalkJourney(raw: RawWalkFile, opts: { nodes?: ReadonlySet<string>; stairClips?: StairClips; nodeNames?: Record<string, string> } = {}): LoadedJourney {
  const j = raw.journey;
  if (!isRec(j)) throw new JourneyError("no journey");
  const id = str(j.id, "journey.id");
  if (!Array.isArray(j.chapters) || j.chapters.length === 0) throw new JourneyError("journey.chapters: expected a non-empty array");
  const segRaw = new Map<string, RawJourneySegment>();
  for (const s of raw.segments ?? []) segRaw.set(str(s.id, "segments[].id"), s);

  const chapters: JourneyChapter[] = [];
  const chapterIds = new Set<string>();
  const usedSegs = new Set<string>();
  j.chapters.forEach((c, ci) => {
    if (!isRec(c)) throw new JourneyError(`chapters[${ci}]: expected an object`);
    const cid = str(c.id, `chapters[${ci}].id`);
    if (chapterIds.has(cid)) throw new JourneyError(`duplicate chapter id "${cid}"`);
    chapterIds.add(cid);
    if (!Array.isArray(c.beats) || c.beats.length === 0) throw new JourneyError(`chapter ${cid}: beats must be a non-empty array`);
    const beats: JourneyBeat[] = c.beats.map((b, bi) => {
      const where = `chapter ${cid} beat ${bi}`;
      if (!isRec(b)) throw new JourneyError(`${where}: expected an object`);
      if (b.kind === "stop") {
        const node = str(b.node, `${where}.node`);
        if (opts.nodes && !opts.nodes.has(node)) throw new JourneyError(`${where}: no node ${node} in the tour`);
        const look = typeof b.look_lon === "number" && Number.isFinite(b.look_lon) ? b.look_lon : 0;
        const dwell = typeof b.dwell_s === "number" && Number.isFinite(b.dwell_s) && b.dwell_s >= 0 ? b.dwell_s : 0;
        const title = typeof b.title === "string" && b.title.trim() ? b.title.trim() : undefined;
        return { kind: "stop", node, look_lon: look, dwell_s: dwell, ...(title ? { title } : {}) };
      }
      if (b.kind === "walk") {
        const seg = str(b.segment, `${where}.segment`);
        if (!segRaw.has(seg)) throw new JourneyError(`${where}: no segment ${seg} in the walk file`);
        usedSegs.add(seg);
        return { kind: "walk", segment: seg };
      }
      throw new JourneyError(`${where}: kind must be "stop" or "walk"`);
    });
    chapters.push({ id: cid, label: str(c.label, `chapters[${ci}].label`), room: typeof c.room === "string" ? c.room : "", beats });
  });

  // the walk segments the journey uses, validated by the same schema the pilot uses
  const segments = [...usedSegs].map((sid) => {
    const s = segRaw.get(sid)!;
    if (opts.nodes && (!opts.nodes.has(s.from) || !opts.nodes.has(s.to))) throw new JourneyError(`segment ${sid}: ${s.from} or ${s.to} is not a node`);
    const stair = opts.stairClips?.[`${s.from}>${s.to}`];
    return { id: sid, from: s.from, to: s.to, frames: s.frames, fps: s.fps, clips: clipsOf(s.clips, s.clips?.length ? undefined : stair), heading_start: s.heading_start, heading_end: s.heading_end };
  });
  let manifest;
  try {
    manifest = parseWalkManifest({ tour: raw.tour || "walk", segments });
  } catch (e) {
    throw new JourneyError(e instanceof Error ? e.message : String(e));
  }
  const journey: Journey = { id, chapters };
  // a walk with no clip of its own (none listed, no stair clip) is a still: it takes STILL_WALK_S of track, not its length
  const timing = new Map<string, SegmentTiming>(segments.map((s) => [s.id, {
    from: s.from, to: s.to, frames: s.frames, fps: s.fps, heading: s.heading_start ?? 0, headingEnd: s.heading_end,
    filmless: Object.keys(s.clips).length === 0,
  }]));
  const track = layoutTrack(journey, timing);
  const manifestSegments = manifest.segments;
  const segmentIndex: Record<string, number> = {};
  manifestSegments.forEach((s, i) => { segmentIndex[s.id] = i; });
  return {
    id, journey, spans: track.spans, chapters: chapterInfos(journey, track.spans), segments: manifestSegments, segmentIndex,
    vfov: typeof raw.vfov_deg === "number" ? raw.vfov_deg : 60, seconds: track.seconds, nodeNames: opts.nodeNames ?? {}, timing,
  };
}

/** The chapters' landings and first spans, read from the track (see ChapterInfo). */
function chapterInfos(journey: Journey, spans: readonly Span[]): ChapterInfo[] {
  return journey.chapters.map((c, ci) => {
    const first = spans.findIndex((s) => s.chapter === ci && s.beat === 0);
    const stop = spans.findIndex((s) => s.chapter === ci && s.kind === "stop");
    // a chapter with no stop (walks only) lands on its first beat; every journey in the data has a stop in each chapter
    const landing = stop >= 0 ? stop : first;
    return { id: c.id, label: c.label, room: c.room, firstSpan: first, stopSpan: landing, p0: spans[landing]!.p0 };
  });
}

/**
 * The same journey with the walks that have no film (`filmless`: their clips are not on the server, or the host could not confirm them)
 * laid out as STILL_WALK_S cross-fades. Pure; the base LoadedJourney is kept as it was parsed.
 */
export function relayout(loaded: LoadedJourney, filmless: ReadonlySet<string>): LoadedJourney {
  const timing = new Map<string, SegmentTiming>();
  for (const [id, t] of loaded.timing) timing.set(id, filmless.has(id) ? { ...t, filmless: true } : t);
  const track = layoutTrack(loaded.journey, timing);
  return { ...loaded, spans: track.spans, chapters: chapterInfos(loaded.journey, track.spans), seconds: track.seconds, timing };
}

/**
 * The track: spans in beat order, with a dissolve where a beat does not start at the node the previous one ended at. Weights are track
 * seconds; the result is normalised so the last span ends at 1.
 */
export interface SegmentTiming { from: string; to: string; frames: number; fps: number; heading: number; headingEnd?: number; filmless?: boolean }
export function layoutSpans(journey: Journey, seg: Map<string, SegmentTiming>): Span[] {
  return layoutTrack(journey, seg).spans;
}
export function layoutTrack(journey: Journey, seg: Map<string, SegmentTiming>): { spans: Span[]; seconds: number } {
  type Raw = Omit<Span, "p0" | "p1" | "lonIn" | "lonOut">;
  const raw: { span: Raw; w: number }[] = [];
  let prevEnd: string | null = null;
  journey.chapters.forEach((c, ci) => {
    c.beats.forEach((b, bi) => {
      if (b.kind === "stop") {
        if (prevEnd !== null && prevEnd !== b.node) raw.push({ w: DISSOLVE_S, span: { kind: "dissolve", chapter: ci, beat: -1, from: prevEnd, to: b.node, segment: null, lon: b.look_lon, lonEnd: b.look_lon } });
        raw.push({ w: STOP_HOLD_S + STOP_DWELL_FACTOR * b.dwell_s, span: { kind: "stop", chapter: ci, beat: bi, from: b.node, to: b.node, segment: null, lon: b.look_lon, lonEnd: b.look_lon } });
        prevEnd = b.node;
      } else {
        const s = seg.get(b.segment);
        if (!s) throw new JourneyError(`no segment ${b.segment}`);
        if (prevEnd !== null && prevEnd !== s.from) raw.push({ w: DISSOLVE_S, span: { kind: "dissolve", chapter: ci, beat: -1, from: prevEnd, to: s.from, segment: null, lon: s.heading, lonEnd: s.heading } });
        raw.push({ w: s.filmless ? WALK_STILL_S : s.frames / s.fps, span: { kind: "walk", chapter: ci, beat: bi, from: s.from, to: s.to, segment: b.segment, lon: s.heading, lonEnd: s.headingEnd ?? s.heading } });
        prevEnd = s.to;
      }
    });
  });
  const total = raw.reduce((t, r) => t + r.w, 0);
  let acc = 0;
  const spans: Span[] = raw.map(({ w, span }) => {
    const p0 = acc / total;
    acc += w;
    return { ...span, p0, p1: acc / total, lonIn: null, lonOut: null };
  });
  // a stop turns from the heading of the walk before it, and towards the heading of the walk after it (within its own hold)
  spans.forEach((sp, i) => {
    if (sp.kind !== "stop") return;
    const prev = spans[i - 1], next = spans[i + 1];
    sp.lonIn = prev && prev.kind === "walk" ? prev.lonEnd : null;
    sp.lonOut = next && next.kind === "walk" ? next.lon : null;
  });
  return { spans, seconds: total };
}

/** Screens of track for a journey of `seconds` (walks at TRACK_SECONDS_PER_SCREEN), within the track bounds. */
export function trackScreens(seconds: number): number {
  return Math.min(TRACK_MAX_SCREENS, Math.max(TRACK_MIN_SCREENS, seconds / TRACK_SECONDS_PER_SCREEN));
}

/**
 * The panorama's look at `t` seconds into a stop of `dur` seconds (pure). It starts at the walk heading before the stop (if any), turns to
 * the stop's look with turnEase over the first min(STAND_TURN_S, 40 % of dur) seconds, holds it, and turns to the heading of the walk after
 * it over the last same-length window. Never a snap: the turn is the same ease the walk uses, and the windows do not overlap.
 */
export function standLon(span: Span, dur: number, t: number): number {
  const win = Math.min(STAND_TURN_S, 0.4 * dur);
  const look = span.lon;
  let lon = look;
  if (span.lonIn !== null && win > 0) lon = span.lonIn + wrapDeg(look - span.lonIn) * turnEase(Math.min(1, Math.max(0, t / win)));
  if (span.lonOut !== null && win > 0) lon = lon + wrapDeg(span.lonOut - look) * turnEase(Math.min(1, Math.max(0, (t - (dur - win)) / win)));
  return lon;
}

/** The span holding track progress p (clamped to the track). */
export function spanAt(spans: readonly Span[], p: number): number {
  if (p <= 0) return 0;
  let lo = 0, hi = spans.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (spans[mid]!.p0 <= p) lo = mid; else hi = mid - 1;
  }
  return lo;
}

/** Progress through a span (0..1) at track progress p. */
export function localProgress(span: Span, p: number): number {
  const w = span.p1 - span.p0;
  return w > 0 ? Math.min(1, Math.max(0, (p - span.p0) / w)) : 1;
}

/** The chapter index that holds track progress p. */
export function chapterAt(spans: readonly Span[], p: number): number {
  return spans[spanAt(spans, p)]!.chapter;
}

/** The chapter after `c`, or null on the last one ("Next room" names it; none on the last chapter). */
export function nextChapter(chapters: readonly ChapterInfo[], c: number): number | null {
  return c + 1 < chapters.length ? c + 1 : null;
}

/**
 * Whether a walk segment can be played: it lists a clip, and (when `available` is given) that clip is known to be there. Before the
 * host has checked the file, a listed clip counts as not yet available (the view shows the panorama dissolve until the check passes).
 */
export function walkPlayable(seg: WalkSegment, available: ReadonlyMap<string, boolean> | null): boolean {
  const urls = Object.values(seg.clips).flatMap((g) => Object.values(g ?? {}).map((c) => c!.url));
  if (urls.length === 0) return false;
  if (available === null) return false;
  return urls.every((u) => available.get(u) === true);
}

/** The clip URLs a journey needs (for the host's availability check). */
export function clipUrls(loaded: LoadedJourney): string[] {
  return [...new Set(loaded.segments.flatMap((s) => Object.values(s.clips).flatMap((g) => Object.values(g ?? {}).map((c) => c!.url))))];
}

/**
 * What the panorama shows for a span at local progress lp (pure; the host acts on it). `jump`: an instant move to the node at `lon`;
 * `fade`: a cross-fade to the node; `hold`: a walk whose film is playing, the panorama stays on its start node.
 */
export interface PanoDecision { node: string; how: "jump" | "fade" | "hold"; lon: number }
export function panoFor(span: Span, lp: number, playable: boolean): PanoDecision {
  if (span.kind === "stop") return { node: span.from, how: "jump", lon: span.lon };
  if (span.kind === "walk" && playable) return { node: span.from, how: "hold", lon: span.lon };
  // a dissolve, or a walk with no film: the panorama cross-fades from its start node to its end node at the middle
  const toEnd = lp >= 0.5;
  return { node: toEnd ? span.to : span.from, how: toEnd && span.to !== span.from ? "fade" : "jump", lon: span.lon };
}

/** Degradations to log (once per segment): a walk beat shown as a panorama dissolve because its clips are missing. */
export function degradedSegments(loaded: LoadedJourney, available: ReadonlyMap<string, boolean> | null): string[] {
  return loaded.segments.filter((s) => !walkPlayable(s, available)).map((s) => s.id);
}

/** The stair clips of a tour, keyed "from>to": a tour link that carries a clip (the duplex stairs), with its 720 copy (clip_m) when it has one. */
export function stairClipsOf(nodes: readonly { id: string; links?: readonly { to: string; clip?: string; clip_m?: string }[] }[]): StairClips {
  const out: StairClips = {};
  for (const n of nodes) for (const l of n.links ?? []) if (l.clip) out[`${n.id}>${l.to}`] = { full: l.clip, ...(l.clip_m ? { m: l.clip_m } : {}) };
  return out;
}

/**
 * The clips the player gets (pure). A walk with no film, or whose clip the host could not confirm, or that stalled (`degraded`), has none:
 * it is a cross-fade of its own. On a phone (`phone720`) a walk with no 720 copy plays its 1080 clip under the 720 tier (a stair plays its
 * clip_m). Other walks are unchanged.
 */
export function playableSegments(segments: readonly WalkSegment[], avail: ReadonlyMap<string, boolean> | null, degraded: ReadonlySet<string>, phone720: boolean): WalkSegment[] {
  return segments.map((s) => {
    if (avail === null || degraded.has(s.id) || !walkPlayable(s, avail)) return { ...s, clips: {} };
    if (phone720 && !s.clips["720"] && s.clips["1080"]) return { ...s, clips: { ...s.clips, "720": s.clips["1080"] } };
    return s;
  });
}

/** The walks of a journey that the view should lay out as stills: no film of their own, or a listed clip the host could not confirm. */
export function filmlessSegments(loaded: LoadedJourney, avail: ReadonlyMap<string, boolean> | null): Set<string> {
  return new Set(avail === null ? [] : loaded.segments.filter((s) => !walkPlayable(s, avail)).map((s) => s.id));
}

/**
 * Position of track progress p on the chapter rail (0..1, pure). The chapters are evenly spaced ticks, so the ticks never crowd each other
 * whatever the chapter lengths; inside a chapter the rail moves with the track (between its tick and the next).
 */
export function railPosition(chapters: readonly ChapterInfo[], p: number): number {
  const n = chapters.length;
  if (n <= 1) return 0;
  let c = 0;
  for (let i = 0; i < n; i++) if (chapters[i]!.p0 <= p) c = i;
  const next = c + 1 < n ? chapters[c + 1]!.p0 : 1;
  const w = next - chapters[c]!.p0;
  const f = w > 0 ? Math.min(1, Math.max(0, (p - chapters[c]!.p0) / w)) : 0;
  return Math.min(1, (c + f) / (n - 1));
}
/**
 * Track progress read back from the scroll position (pure). A chapter jump or a Next/Back glide sets the scroll to the span's first pixel;
 * the browser rounds scrollTop, so the read-back can be a fraction of a pixel short, and that short position is the span BEFORE (a
 * "To Kitchen" rail and a walk caption on the kitchen stop). A move under `SCROLL_NOISE_PX` keeps the current track progress.
 */
export const SCROLL_NOISE_PX = 1.5;
export function trackProgressFromScroll(scrollTop: number, maxScroll: number, current: number): number {
  if (!(maxScroll > 0)) return current;
  const v = Math.min(1, Math.max(0, scrollTop / maxScroll));
  return Math.abs(v - current) * maxScroll < SCROLL_NOISE_PX ? current : v;
}

/** Position of tick i on the rail (0..1) for n chapters. */
export const tickPosition = (i: number, n: number) => (n > 1 ? i / (n - 1) : 0);

/** Track progress a chapter jump lands on (its stop; see ChapterInfo). Clamped to the chapter list. */
export function landingP(chapters: readonly ChapterInfo[], c: number): number {
  return chapters[Math.min(chapters.length - 1, Math.max(0, c))]!.p0;
}

/** The title and the count of the rail for track progress p: a stop names its room; a walk or a dissolve names the room it is going to. */
export function railTitle(span: Span, roomLabel: string): string {
  return span.kind === "stop" ? roomLabel : `To ${roomLabel}`;
}

/**
 * The room on screen for a span (pure): a stop is its own room (its beat's `title`, else the node's room name); a walk or a dissolve is
 * the room it is going to. Never the chapter label, which names the chapter, not the place. Falls back to the chapter label only when the
 * tour does not name the node.
 */
export function placeOf(loaded: LoadedJourney, span: Span): string {
  const fallback = loaded.chapters[span.chapter]?.label ?? "";
  const stopPlace = (sp: Span) => {
    const beat = loaded.journey.chapters[sp.chapter]?.beats[sp.beat];
    const title = beat && beat.kind === "stop" ? beat.title : undefined;
    return title ?? loaded.nodeNames[sp.from] ?? fallback;
  };
  if (span.kind === "stop") return stopPlace(span);
  // a walk or a dissolve goes to the stop it arrives at: it is named as that stop is (the same title on screen before and after)
  const i = loaded.spans.indexOf(span);
  for (let k = i + 1; i >= 0 && k < loaded.spans.length; k++) {
    const next = loaded.spans[k]!;
    if (next.kind === "stop" && next.from === span.to) return stopPlace(next);
  }
  return loaded.nodeNames[span.to] ?? fallback;
}
