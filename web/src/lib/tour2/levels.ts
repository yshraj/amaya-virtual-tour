/*
 * Levels and heights (pure). The duplex has two levels ("lower" and "upper", floor-to-floor 3.445 m); the simplex has one (index 0).
 * The data writes levels as strings and heights as {v, prov} objects; this module turns them into indices and metres once, so the
 * rest of the viewer works on numbers.
 */
import type { Tour, TourNode, TourRoom } from "./model";

export const FLOOR_TO_FLOOR = 3.445;
const FALLBACK_CEILING = 2.85;

export function levelIndex(l: unknown): number {
  if (typeof l === "number" && Number.isFinite(l)) return l;
  if (l === "upper") return 1;
  return 0;
}

/** A height in metres from a number or a {v, prov} object; `fallback` when it is absent or null (not asserted in the data). */
export function heightOf(v: unknown, fallback: number): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (v && typeof v === "object" && typeof (v as { v?: unknown }).v === "number") return (v as { v: number }).v;
  return fallback;
}

/** The level of a room: its own `level` field, else the id prefix ("U-" is the upper level in the duplex data), else the lower level. */
export function roomLevel(r: TourRoom): number {
  if (r.level !== undefined) return levelIndex(r.level);
  return r.id.startsWith("U-") ? 1 : 0;
}

/** Floor height of a level, metres. */
export const levelZ = (level: number) => level * FLOOR_TO_FLOOR;

/** Numeric heights and node levels/z for the viewer. Returns a new tour; the input is not changed. */
export function normaliseTour(t: Tour): Tour {
  const h = t.heights ?? {};
  const heights: Record<string, number> = {
    false_ceiling_m: heightOf(h.false_ceiling_m, FALLBACK_CEILING),
    slab_soffit_m: heightOf(h.slab_soffit_m, 3.05),
    kitchen_ceiling_m: heightOf(h.kitchen_ceiling_m, 2.75),
    eye_m: heightOf(h.eye_m, 1.5),
  };
  const nodes: TourNode[] = t.nodes.map((n) => {
    const level = levelIndex(n.level);
    // the node's own floor (the stair's turn landing is off its level's floor); the level floor only when the data gives none
    const z = typeof n.z === "number" ? n.z : typeof n.z_floor === "number" ? n.z_floor : levelZ(level);
    return { ...n, level, z };
  });
  const rooms = t.rooms.map((r) => ({ ...r, level: roomLevel(r) }));
  return { ...t, heights: heights as Tour["heights"], nodes, rooms };
}

/** Number of levels in the tour (1 for the simplex, 2 for the duplex). */
export const levelCount = (t: Tour) => Math.max(1, ...t.nodes.map((n) => levelIndex(n.level) + 1));

/** Nodes of one level. */
export const nodesOnLevel = (t: Tour, level: number): TourNode[] => t.nodes.filter((n) => levelIndex(n.level) === level);

/** The node of `level` nearest (in plan) to a point; null when that level has no node. */
export function nearestOnLevel(t: Tour, level: number, xy: [number, number]): TourNode | null {
  let best: TourNode | null = null, bd = Infinity;
  for (const n of nodesOnLevel(t, level)) {
    const d = Math.hypot(n.xy[0] - xy[0], n.xy[1] - xy[1]);
    if (d < bd) { bd = d; best = n; }
  }
  return best;
}

/** True when a link is a stair (its path climbs a flight; the duplex stair links are the only ones that change level). */
export function isStairLink(from: TourNode, to: TourNode, via: string | null | undefined): boolean {
  return levelIndex(from.level) !== levelIndex(to.level) || (via ?? "").startsWith("stair");
}

/**
 * How a stair link is walked: its clip when it has one and motion is allowed, otherwise the 450 ms dissolve. A clip that cannot be played
 * falls back to the dissolve at run time (the engine lands the view on the target either way).
 */
export function stairMotion(link: { clip?: string } | undefined, reducedMotion: boolean): "clip" | "dissolve" {
  return link?.clip && !reducedMotion ? "clip" : "dissolve";
}

/** Camera of a clip at its ends: the viewer's jump() pitch (landscape) and its default fov (vertical, three.js). Clips are rendered with these. */
export const CLIP_LAT = -8;
export const CLIP_FOV = 70;

/**
 * The film a link plays: `clip` (desktop) or `clip_m` (1280 wide, on phones when the link has one), with its poster. Null when the
 * link has no clip. Paths are relative to the site root (no leading slash in the data); the caller adds the slash.
 */
export function clipAsset(link: { clip?: string; clip_m?: string; poster?: string } | undefined, mobile: boolean): { src: string; poster: string | null } | null {
  if (!link?.clip) return null;
  return { src: mobile && link.clip_m ? link.clip_m : link.clip, poster: link.poster ?? null };
}
