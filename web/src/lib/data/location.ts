"use client";

import { useEffect, useState } from "react";
import { warmLocationMap } from "@/lib/location/warm";

/*
 * Location data (local files, OpenStreetMap ODbL). Landmarks are a curated short list written by
 * visual-test/phase4/v1/make_location_wide.py with distances measured from the map data:
 *   straightKm  straight line from the site centre (the site position itself is estimated to about 15 m)
 *   roadKm      approximate shortest route over the mapped road network; null when the data cannot support a figure
 *   conf        established = OSM + Wikidata/Wikipedia; mapped = OSM outline; point = single OSM point (position approximate)
 * No travel times are given anywhere.
 */
export type LL = [number, number];
export interface Landmark { id: string; name: string; osmName: string; cat: string; ll: LL; straightKm: number; roadKm: number | null; roadNote?: string; conf: "established" | "mapped" | "point"; dir: string }
export interface LocationData { site: LL; landmarks: Landmark[]; wide: GeoJSON.FeatureCollection; near: GeoJSON.FeatureCollection; roadLabels: { name: string; ll: LL }[]; distanceNote: string }

export const CAT: Record<string, { label: string; colour: string }> = {
  education: { label: "Education", colour: "#3f6ea8" },
  health: { label: "Healthcare", colour: "#b5473f" },
  shopping: { label: "Shopping", colour: "#8a5aa0" },
  business: { label: "Business", colour: "#56636f" },
  landmark: { label: "Landmarks", colour: "#9b6f2c" },
  park: { label: "Parks", colour: "#4b8653" },
  transit: { label: "Transport", colour: "#2f8a8a" },
};
export const CONF_LABEL: Record<Landmark["conf"], string> = {
  established: "Well-known place (OpenStreetMap + Wikidata)",
  mapped: "Mapped site (OpenStreetMap)",
  point: "Mapped point (OpenStreetMap); position approximate",
};

const KX = 111.32 * Math.cos((23.11 * Math.PI) / 180), KY = 110.57;
const km = (a: LL, b: LL) => Math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY);

/** One label per main road, at the point of that road nearest to 1.2 km from the site (keeps labels near the action). */
function roadLabels(wide: GeoJSON.FeatureCollection, site: LL): { name: string; ll: LL }[] {
  const best = new Map<string, { d: number; ll: LL }>();
  for (const f of wide.features) {
    const p = f.properties as { k?: string; c?: number; name?: string } | null;
    if (p?.k !== "road" || !p.name || (p.c ?? 9) > 1 || f.geometry.type !== "LineString") continue;
    const cs = f.geometry.coordinates as LL[];
    for (let i = 0; i + 1 < cs.length; i++) {
      const m: LL = [(cs[i]![0] + cs[i + 1]![0]) / 2, (cs[i]![1] + cs[i + 1]![1]) / 2];
      const d = Math.abs(km(m, site) - 1.2);
      if (km(m, site) < 6 && d < (best.get(p.name)?.d ?? Infinity)) best.set(p.name, { d, ll: m });
    }
  }
  return [...best.entries()].slice(0, 6).map(([name, v]) => ({ name, ll: v.ll }));
}

let cache: Promise<LocationData> | null = null;
export function loadLocation(): Promise<LocationData> {
  cache ??= Promise.all([
    fetch("/data/location_wide.json").then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }),
    fetch("/data/location.json").then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }),
  ]).then(([w, n]) => {
    const site = w.properties.site as LL;
    return { site, landmarks: w.properties.landmarks, wide: w, near: n, roadLabels: roadLabels(w, site), distanceNote: w.properties.distanceNote } as LocationData;
  });
  cache.catch(() => { cache = null; });
  return cache;
}

/** WP-L: fetch both location files ahead of the view (no parse cost beyond what the view needs later). */
export function warmLocation(): void { loadLocation().catch(() => {}); }

export function useLocationData(active: boolean): LocationData | null {
  const [d, setD] = useState<LocationData | null>(null);
  useEffect(() => {
    if (!active) return;
    // WP-L: the map code starts with the data, not after it (it does not need the register)
    warmLocationMap();
    let live = true;
    loadLocation().then((x) => live && setD(x)).catch(() => {});
    return () => { live = false; };
  }, [active]);
  return d;
}
