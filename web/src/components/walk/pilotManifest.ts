// P7-D5: builds the D4 walk manifest and the pilot route from web/public/data/walk-simplex-pilot.json (the pilot file, no journey) and the
// node names from web/public/data/tours/simplex2.json. Nothing about the route is hard-coded here: the interior lane replaces
// the film and the data file, and this module follows. Clips come from the data when it lists them (`segments[].clips`,
// { tier, gop, url }); the naming convention below is only the fallback used while the data lists none (the pilot, `clips: []`).
import walkData from "../../../public/data/walk-simplex-pilot.json";
import tourData from "../../../public/data/tours/simplex2.json";
import { parseWalkManifest, type WalkManifest } from "@/lib/walk/schema";

/** One encoded file as walk-simplex.json lists it (INT contract): tier "1080p-g12", path relative to public/, keyframe_interval. */
interface RawClipList { tier: string; path: string; keyframe_interval?: number; bytes?: number }
interface RawSegment {
  id: string;
  from: string;
  to: string;
  frames: number;
  fps: number;
  heading_start: number;
  heading_end: number;
  honest: string;
  clips?: RawClipList[];
  checks?: { end_links_L?: string[] };
}
interface RawWalk { vfov_deg: number; segments: RawSegment[] }
interface RawTour { nodes: { id: string; name: string; links?: { to: string }[] }[] }

const FALLBACK_GOPS = ["g12", "g6"] as const;
const FALLBACK_TIERS = [1080, 720] as const;

export function buildPilotManifest(raw: RawWalk): WalkManifest {
  const s = raw.segments[0];
  if (!s) throw new Error("walk-simplex-pilot.json has no segment");
  const clips: Record<string, Record<string, { url: string }>> = {};
  if (s.clips && s.clips.length > 0) {
    for (const c of s.clips) {
      const m = /^(\d+)p-g(\d+)$/.exec(c.tier);
      if (!m) throw new Error(`walk-simplex.json clip tier "${c.tier}" is not <height>p-g<gop>`);
      (clips[m[1]!] ??= {})[`g${m[2]}`] = { url: `/${c.path}` };
    }
  } else {
    for (const tier of FALLBACK_TIERS) {
      clips[`${tier}`] = {};
      for (const gop of FALLBACK_GOPS) clips[`${tier}`]![gop] = { url: `/media/walk_p7/pilot/${s.id}.h264_${tier}_${gop}.mp4` };
    }
  }
  return parseWalkManifest({
    tour: "simplex",
    segments: [{ id: s.id, from: s.from, to: s.to, frames: s.frames, fps: s.fps, clips, beats: [], dissolve: "none" }],
  });
}

const RAW = walkData as unknown as RawWalk;
const TOUR = tourData as unknown as RawTour;
const SEG = RAW.segments[0]!;

function nameOf(id: string): string {
  const n = TOUR.nodes.find((x) => x.id === id);
  if (!n) throw new Error(`simplex2.json has no node ${id}`);
  return n.name;
}

export const PILOT_MANIFEST: WalkManifest = buildPilotManifest(RAW);
export const PILOT_HEADINGS = { start: SEG.heading_start, end: SEG.heading_end };
/** Vertical field of view of the recorded walk (degrees), from the data file. */
export const PILOT_VFOV = RAW.vfov_deg;
/** Last frame time (the film's final frame; the scrub player's duration is frames / fps, 0.04 s longer). */
export const PILOT_LAST_FRAME_S = (SEG.frames - 1) / SEG.fps;

/**
 * The room after the end stop: the first real link of the end node in the tour data (never the end node itself). The walk data's
 * checks.end_links_L is used when it lists one; it may be empty (INT fix), so the tour's links are the source of truth.
 * null when the end node has no link to another room: the end cue then says nothing and is not shown.
 */
function nextAfter(end: string): string | null {
  const fromWalk = SEG.checks?.end_links_L?.find((id) => id !== end);
  if (fromWalk) return fromWalk;
  const node = TOUR.nodes.find((x) => x.id === end);
  const link = node?.links?.find((l) => l.to !== end);
  return link ? link.to : null;
}
const NEXT_ID = nextAfter(SEG.to);
export const PILOT_ROUTE = {
  from: SEG.from,
  to: SEG.to,
  fromName: nameOf(SEG.from),
  toName: nameOf(SEG.to),
  nextId: NEXT_ID,
  nextName: NEXT_ID ? nameOf(NEXT_ID) : null,
  honest: SEG.honest,
} as const;
