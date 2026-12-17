"use client";

import { useEffect, useState } from "react";
import { loadRegister, type AmayaIndex } from "./register";
import type { IdIndex } from "@/lib/hero/idMask";
import type { CameraSidecar } from "@/types/camera";

/*
 * Data loading for the experience. Shots come from public/data/shots.json, which export_web.py writes from the
 * camera registry (visual-test/phase4/cameras/camera_registry.json). Nothing here lists cameras by hand.
 */

export type Orientation = "landscape" | "portrait";
export interface Shot {
  id: string;
  label: string;
  /** "hero" = the composed landing view (one per orientation, linked by `pair`); "orbit" = the other three of the four turnable
   *  views around the towers (same pairing); "secondary" = extra view-only images; "closeup" = a close top-down still per tower (N3). */
  role: "hero" | "orbit" | "secondary" | "closeup";
  /** Position in the four-view rotation (0 = the hero), for hero and orbit shots. */
  stop?: number;
  /** Rotation set: "L" (landscape screens) or "P" (portrait screens); transition clips are media/orbit/<set><segment>_<fwd|rev>.mp4. */
  orbitSet?: string;
  /** Which side of the towers the camera stands on (east / north / west / south), for the rotation label. */
  side?: string;
  /** Compass bearing (degrees, true north) from the towers to the camera. */
  bearing?: number;
  /** Gallery view: the side of the four (stop number) the camera moves out from to reach this view. */
  hub?: number;
  /** Gallery view with a short live clip (public path), played once when the view opens; its last frame is the still. */
  live?: string;
  orientation: Orientation;
  pair: string | null;
  render: string;
  /** "final" = production still; "interim" = preview still until the production render lands. */
  beauty: string;
  /** N6: time-of-day presets rendered for this camera (renders/<id>_tod_<preset>.webp); Day is the still itself. */
  tod?: string[];
}

export type HeroSidecar = CameraSidecar & { camera: string; orientation?: Orientation; image: { hero: string; heroSmall: string; id: string }; provenance: Record<string, string> };

export interface Credits { mapLine: string; renderLabel: string; ccBy: string[]; ccByNote: string; cc0?: string[]; cc0Note?: string }

export interface AmayaData { idx: AmayaIndex; idIndex: IdIndex; credits: Credits; shots: Shot[] }

const json = <T,>(url: string): Promise<T> => fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json() as Promise<T>; });

let cache: Promise<AmayaData> | null = null;
function loadAll(): Promise<AmayaData> {
  cache ??= Promise.all([
    loadRegister(),
    json<IdIndex>("/data/id_index.json"),
    json<Credits>("/data/credits.json"),
    json<{ shots: Shot[] }>("/data/shots.json"),
  ]).then(([idx, idIndex, credits, s]) => ({ idx, idIndex, credits, shots: s.shots }));
  // A failed load must not be cached: the next mount retries.
  cache.catch(() => { cache = null; });
  return cache;
}

const sidecars = new Map<string, Promise<HeroSidecar>>();
export function loadSidecar(shot: string): Promise<HeroSidecar> {
  let p = sidecars.get(shot);
  if (!p) {
    p = json<HeroSidecar>(`/data/cameras/${shot}.json`);
    sidecars.set(shot, p);
    p.catch(() => sidecars.delete(shot));
  }
  return p;
}

/** The hero shot for a viewport orientation (H1d landscape / PH2 portrait in the current registry). */
export function heroFor(shots: Shot[], o: Orientation): Shot | undefined {
  return shots.find((s) => s.role === "hero" && s.orientation === o) ?? shots.find((s) => s.role === "hero") ?? shots[0];
}

/** Resolve the shot to show: a valid requested shot (swapped to its pair for the screen orientation when it has one), else the hero. */
export function resolveShot(shots: Shot[], requested: string | null, o: Orientation): Shot | undefined {
  const r = requested ? shots.find((s) => s.id === requested) : undefined;
  if (!r) return heroFor(shots, o);
  if (r.orientation !== o && r.pair) return shots.find((s) => s.id === r.pair) ?? r;
  return r;
}

export function useAmaya(): { data: AmayaData | null; error: string | null } {
  const [data, setData] = useState<AmayaData | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    loadAll().then((d) => live && setData(d)).catch((e: unknown) => live && setError(String(e)));
    return () => { live = false; };
  }, []);
  return { data, error };
}

/** The four turnable views for a screen orientation, in rotation order (stop 0 = the hero). */
export function orbitStops(shots: Shot[], o: Orientation): Shot[] {
  return shots.filter((s) => s.stop !== undefined && s.orientation === o).sort((a, b) => (a.stop ?? 0) - (b.stop ?? 0));
}
