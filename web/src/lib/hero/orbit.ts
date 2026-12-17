"use client";

import type { Shot } from "@/lib/data/useAmaya";
import { buildEdges, flyClip, locClip, reverseClip, shortestPath, turnClip, LOCATION } from "@/lib/hero/planner";

export { flyClip, locClip, reverseClip, turnClip, LOCATION };

/*
 * Four-view rotation around the towers. Each turn between neighbouring views is a short pre-rendered clip from the same
 * Blender scene as the stills (visual-test/phase4/v2_preview/v2_tests.py --orbit-seq): real perspective and lighting all the
 * way round, eased in the render (slow start, slow stop). Clips are local files, fetched once into memory as blobs so they
 * play instantly and work on servers without range requests.
 *   media/orbit/<set><segment>_fwd.mp4  stop s -> s+1  (the camera moves to its right)
 *   media/orbit/<set><segment>_rev.mp4  stop s+1 -> s  (the camera moves to its left)
 * Gallery views and the Location pull-up are moves of the same camera (visual-test/phase4/orbit/transitions.py,
 * docs/phase4/v1/TRANSITIONS.md):
 *   media/fly/<set>_<view>_fwd.mp4      hub side -> gallery view (rev: back to the hub side)
 *   media/fly/<set>_loc<stop>_fwd.mp4   side -> straight down from high above the site, north up (rev: back down)
 */
export type Dir = 1 | -1;

const clips = new Map<string, Promise<string>>();
/** In-flight fetches started only to warm a clip (nobody is waiting on them yet): these may be cancelled (abortWarmClips). */
const warming = new Map<string, AbortController>();
/** When each clip was last asked for. The Map order is least recently used first (an entry is re-inserted on every use). */
const usedAt = new Map<string, number>();
/**
 * Audit 2026-12-17: every clip blob used to stay in memory for the whole visit (a long session walked the whole 239 MB set). Only the
 * most recently used clips are kept now. A clip asked for in the last PIN_MS is never revoked: it may be playing or armed behind the
 * move on screen. An evicted clip is simply fetched again (the browser's HTTP cache usually still has it).
 */
export const CLIP_CACHE_MAX = 14;
const PIN_MS = 30_000;
function touch(url: string, p: Promise<string>) { clips.delete(url); clips.set(url, p); usedAt.set(url, Date.now()); }
function evictClips(): void {
  if (clips.size <= CLIP_CACHE_MAX) return;
  const now = Date.now();
  for (const [url, p] of [...clips]) {
    if (clips.size <= CLIP_CACHE_MAX) return;
    if (now - (usedAt.get(url) ?? 0) < PIN_MS) continue;
    clips.delete(url); usedAt.delete(url);
    warming.get(url)?.abort(); warming.delete(url);
    p.then((u) => URL.revokeObjectURL(u), () => undefined);
  }
}
/** Number of clips held (blob URLs alive plus downloads in flight). For tests and the dev HUD. */
export const clipCacheSize = () => clips.size;
/** Blob URL for a clip (cached; a failed fetch is retried next time). `warm`: nobody needs it yet, so the fetch can be cancelled later.
 *  A call that really needs the clip (warm = false) takes over a warm fetch that is already in flight, so it is never cancelled under it. */
export function loadClip(url: string, warm = false): Promise<string> {
  let p = clips.get(url);
  if (p) { if (!warm) warming.delete(url); touch(url, p); return p; }
  const ctl = warm && typeof AbortController !== "undefined" ? new AbortController() : null;
  if (ctl) warming.set(url, ctl);
  p = fetch(url, ctl ? { signal: ctl.signal } : undefined).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.blob(); }).then((b) => { warming.delete(url); return URL.createObjectURL(b); });
  touch(url, p);
  const mine = p;
  p.catch(() => { if (clips.get(url) === mine) { clips.delete(url); usedAt.delete(url); } if (warming.get(url) === ctl) warming.delete(url); });
  evictClips();
  return p;
}
/** Cancel the warm-only clip downloads still in flight (the buyer stepped into the live walk: those bytes would only compete with it). Finished clips stay cached.
 */
export function abortWarmClips(): void {
  for (const [url, c] of [...warming]) { c.abort(); warming.delete(url); clips.delete(url); usedAt.delete(url); }   // dropped now, not when the rejection arrives: a request in between must start a new fetch, not share the aborted one
}
export const warmClip = (url: string) => loadClip(url, true);

/** Neighbouring stop in a direction, with wraparound. */
export function nextStop(stops: Shot[], cur: Shot, dir: Dir): Shot {
  const i = stops.findIndex((s) => s.id === cur.id);
  return stops[(i + dir + stops.length) % stops.length]!;
}

/** Shortest way round from stop a to stop b: direction and number of steps. */
export function route(n: number, a: number, b: number): { dir: Dir; steps: number } {
  const f = (b - a + n) % n;
  return f <= n - f ? { dir: 1, steps: f } : { dir: -1, steps: n - f };
}

export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Where a view sits on the rotation: its own stop, or the hub side of a gallery view. */
export const baseStop = (v: Shot): number | undefined => v.stop ?? v.hub;

/** One move: a clip and where it lands (a shot id, or the location map). */
export interface Step { url: string; to: string }

/**
 * The camera's cheapest way from the current view to a target view, in seconds (planner.ts): out of a gallery view back to its side,
 * round the towers, and out again. Only the endpoints' spurs are added to the graph: a gallery view is a dead end for any other route.
 * Empty when there is no way (views without a side, another set) or nothing to do.
 */
export function planTo(stops: Shot[], cur: Shot, target: Shot): Step[] {
  const set = cur.orbitSet, n = stops.length;
  if (!set || target.orbitSet !== set || cur.id === target.id || n < 2) return [];
  if (baseStop(cur) === undefined || baseStop(target) === undefined) return [];
  const edges = buildEdges([...stops, cur, target], set, n);
  return shortestPath(edges, cur.id, target.id).map(({ url, to }) => ({ url, to }));
}

/** Images -> Location: the cheapest way to the map, usually back to the side and then the pull-up from that side. */
export function planToLocation(stops: Shot[], cur: Shot): Step[] {
  const set = cur.orbitSet;
  if (!set || baseStop(cur) === undefined) return [];
  const edges = buildEdges([...stops, cur], set, stops.length);
  return shortestPath(edges, cur.id, LOCATION).map(({ url, to }) => ({ url, to }));
}

/**
 * The pull-up's end frame (transitions.py SKY): a north-up camera straight above the site origin (the map's site point), pitched
 * 0.5 degrees off vertical, so the image centre is a few metres north of the site. Ground width across the image = height * 36 / lens.
 */
export const SKY: Record<string, { height: number; lens: number }> = { L: { height: 2600, lens: 30 }, P: { height: 2600, lens: 60 } };
export function skyView(set: string, imageWidthPx: number): { mpp: number; northM: number } | null {
  const k = SKY[set];
  if (!k || !(imageWidthPx > 0)) return null;
  return { mpp: (k.height * 36) / k.lens / imageWidthPx, northM: k.height / Math.tan((89.5 * Math.PI) / 180) };
}
/** Web-map zoom (512 px tiles) that shows `mpp` metres per CSS pixel at a latitude. */
export const zoomForMpp = (mpp: number, lat: number) => Math.log2((40075016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * mpp));
