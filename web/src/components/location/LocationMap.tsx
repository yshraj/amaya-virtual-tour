"use client";

import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { trackContext } from "@/lib/rendering/webglContext";
import { CAT, type LocationData } from "@/lib/data/location";
import { zoomForMpp } from "@/lib/hero/orbit";
import { mapWorkerUrlNow } from "@/lib/location/warm";

/** A north-up view straight down at the site: metres per CSS pixel, and how far north of the site the view centre is. */
import type { SkyView } from "@/lib/location/types";
export type { SkyView } from "@/lib/location/types";
const NO_PAD = { top: 0, right: 0, bottom: 0, left: 0 };
const skyCamera = (site: [number, number], v: SkyView) => ({
  center: [site[0], site[1] + v.northM / 111320] as [number, number], zoom: zoomForMpp(v.mpp, site[1]), bearing: 0, pitch: 0, padding: NO_PAD,
});

/*
 * Factual location map. Everything is local:
 *   public/data/location_wide.json  city scale: main roads, rail, metro, rivers, lakes, parks + curated landmarks with measured distances
 *   public/data/location.json       site scale: building footprints, the plot, the three towers, the placement estimate
 * Both are written from OpenStreetMap (+ Microsoft footprints), ODbL, by visual-test/phase4/v1/make_location*.py. No tile server,
 * no satellite, no glyphs or sprites: the style has GeoJSON layers only and every label is an HTML marker.
 * Geography is never altered for looks; the cinematic aerial is a separate view.
 * Camera handover (docs/phase4/v1/TRANSITIONS.md): when the buyer comes from the images, the camera has pulled up to a north-up view
 * straight above the site; the map starts at exactly that scale and orientation (`handover`) and then settles into its own view.
 * Going back (`leave`), the map first flies to that same view and reports when it is there, so the camera can take over.
 */
// WP-L: the worker is set when the map is created (mapWorkerUrlNow: the blob fetched during the warm-up, else the file itself)

const STYLE = (d: LocationData): StyleSpecification => ({
  version: 8,
  sources: { wide: { type: "geojson", data: d.wide }, near: { type: "geojson", data: d.near },
    link: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    view: { type: "geojson", data: { type: "FeatureCollection", features: [] } } },
  layers: [
    { id: "bg", type: "background", paint: { "background-color": "#efebe3" } },
    { id: "park", type: "fill", source: "wide", filter: ["==", ["get", "k"], "park"], paint: { "fill-color": "#d9e2cc" } },
    { id: "water", type: "fill", source: "wide", filter: ["==", ["get", "k"], "water"], paint: { "fill-color": "#c6d8e3" } },
    { id: "river", type: "line", source: "wide", filter: ["==", ["get", "k"], "river"], paint: { "line-color": "#c6d8e3", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.5, 15, 8] } },
    { id: "near-area", type: "fill", source: "near", minzoom: 13, filter: ["==", ["get", "k"], "area"], paint: { "fill-color": ["match", ["get", "cls"], "grass", "#dce4cf", "#e6e1d6"] } },
    { id: "bld", type: "fill", source: "near", minzoom: 13.5, filter: ["==", ["get", "k"], "building"],
      paint: { "fill-color": "#dcd6cb", "fill-outline-color": "#cbc4b6", "fill-opacity": ["interpolate", ["linear"], ["zoom"], 13.5, 0, 14.5, 1] } },
    { id: "rail", type: "line", source: "wide", filter: ["==", ["get", "k"], "rail"], paint: { "line-color": "#b9b2a5", "line-width": 1.2, "line-dasharray": [3, 2] } },
    { id: "metro", type: "line", source: "wide", filter: ["==", ["get", "k"], "metro"], paint: { "line-color": "#7fa7b8", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.2, 15, 3] } },
    { id: "road-case", type: "line", source: "wide", filter: ["==", ["get", "k"], "road"], layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#d4ccbd", "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 10, ["match", ["get", "c"], 0, 3, 1, 2, 2, 1.2, 0.6], 16, ["match", ["get", "c"], 0, 26, 1, 18, 2, 13, 9]] } },
    { id: "road", type: "line", source: "wide", filter: ["==", ["get", "k"], "road"], layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": ["match", ["get", "c"], 0, "#f6e7c6", "#ffffff"], "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 10, ["match", ["get", "c"], 0, 2, 1, 1.2, 2, 0.7, 0.3], 16, ["match", ["get", "c"], 0, 22, 1, 15, 2, 10, 7]] } },
    { id: "link", type: "line", source: "link", layout: { "line-cap": "round" }, paint: { "line-color": "#75582b", "line-width": 2, "line-dasharray": [2, 2] } },
    { id: "plot", type: "fill", source: "near", filter: ["==", ["get", "k"], "plot"], paint: { "fill-color": "rgba(201,164,106,0.18)" } },
    { id: "plot-line", type: "line", source: "near", filter: ["==", ["get", "k"], "plot"], paint: { "line-color": "#8a6a3a", "line-width": 1.5, "line-dasharray": [3, 2] } },
    { id: "unc", type: "line", source: "near", minzoom: 15, filter: ["==", ["get", "k"], "uncertainty"], paint: { "line-color": "#8a6a3a", "line-width": 1, "line-dasharray": [1, 2] } },
    { id: "view-wedge", type: "fill", source: "view", paint: { "fill-color": "rgba(201,164,106,0.16)" } },
    { id: "view-wedge-line", type: "line", source: "view", paint: { "line-color": "#8a6a3a", "line-width": 1.2, "line-dasharray": [2, 2] } },
    { id: "tower", type: "fill", source: "near", filter: ["==", ["get", "k"], "tower"], paint: { "fill-color": "#9b7540" } },
  ],
});

interface Props {
  data: LocationData;
  selected: string | null;
  category: string;
  onSelect: (id: string | null) => void;
  insetLeft?: number;
  insetBottom?: number;
  /** Start exactly at the camera's view from above (arriving from the images). */
  handover?: SkyView | null;
  /** Fly to the camera's view from above, then call onLeft (returning to the images). */
  leave?: SkyView | null;
  onReady?: () => void;
  onLeft?: () => void;
  /** The chosen home's view direction (true bearing, degrees) and its words: a soft wedge from the site that way. Null: nothing is drawn. */
  facing?: { bearing: number; label: string } | null;
}

/** A wedge from the site towards a true bearing (a view cone, not a measured sight line): the corner points, and the point its label sits at. */
const WEDGE_M = 1100, WEDGE_HALF = 24;
function wedge(site: [number, number], bearing: number): { ring: [number, number][]; mid: [number, number] } {
  const pt = (b: number, m: number): [number, number] => { const r = (b * Math.PI) / 180; return [site[0] + (Math.sin(r) * m) / (111320 * Math.cos((site[1] * Math.PI) / 180)), site[1] + (Math.cos(r) * m) / 111320]; };
  const ring: [number, number][] = [site];
  for (let k = 0; k <= 8; k++) ring.push(pt(bearing - WEDGE_HALF + (k * 2 * WEDGE_HALF) / 8, WEDGE_M));
  ring.push(site);
  return { ring, mid: pt(bearing, WEDGE_M * 0.62) };
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export default function LocationMap({ data, selected, category, onSelect, insetLeft = 0, insetBottom = 0, handover, leave, onReady, onLeft, facing }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markers = useRef(new Map<string, HTMLElement>());
  const pad = useRef({ top: 80, right: 60, left: insetLeft + 24, bottom: insetBottom + 24 });
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const sel = useRef(onSelect);
  sel.current = onSelect;
  const cbs = useRef({ onReady, onLeft });
  /** WP-X2 (X1-07): hides the labels that would collide on screen; set by the mount effect, called after a category change. */
  const declutterNow = useRef<(() => void) | null>(null);
  const selRef = useRef(selected);
  selRef.current = selected;
  cbs.current = { onReady, onLeft };
  const start = useRef(handover ?? null);
  /** The map uses its own padding (panel insets) only once it has left the camera's view. */
  const settled = useRef(!handover);
  const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const site = data.site;
    let map: maplibregl.Map;
    const sky = start.current ? skyCamera(site, start.current) : null;
    let arrive = 0;
    maplibregl.setWorkerUrl(mapWorkerUrlNow());
    try {
      map = new maplibregl.Map({
        container: el, style: STYLE(data), center: sky?.center ?? site, zoom: sky?.zoom ?? (reduce ? 14.4 : 11), minZoom: 9.5, maxZoom: 18, maxPitch: 55,
        attributionControl: false, dragRotate: true, maxBounds: [[site[0] - 0.4, site[1] - 0.35], [site[0] + 0.4, site[1] + 0.35]],
      });
    } catch { setState("error"); return; }
    mapRef.current = map;
    trackContext(map.getCanvas());
    map.addControl(new maplibregl.NavigationControl({ showZoom: true, showCompass: true, visualizePitch: true }), "top-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");
    map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: "© OpenStreetMap contributors (ODbL) · Building footprints © Microsoft (ODbL)" }), "bottom-right");
    if (!sky) map.setPadding(pad.current);
    const s = document.createElement("div"); s.className = "map-site";
    s.innerHTML = '<span class="map-site-name">AMAYA</span><span class="map-site-pin"></span>';
    new maplibregl.Marker({ element: s, anchor: "bottom" }).setLngLat(site).addTo(map);
    for (const l of data.landmarks) {
      const e = document.createElement("button");
      e.type = "button"; e.className = "map-lm"; e.dataset.cat = l.cat; e.dataset.id = l.id;
      e.style.setProperty("--c", CAT[l.cat]?.colour ?? "#555");
      e.setAttribute("aria-label", `${l.name}, ${l.straightKm} km`);
      const dot = document.createElement("span"); dot.className = "map-lm-dot";
      const nm = document.createElement("span"); nm.className = "map-lm-name"; nm.textContent = l.name;
      e.append(dot, nm);
      // WP-X2 (X1-07): the touch area is at least 44 px tall (the visible dot and name stay centred on the point); the label collision
      // below uses the visible dot and name only, so the transparent touch box does not hide labels.
      e.style.minHeight = "44px"; e.style.minWidth = "44px";
      e.addEventListener("click", (ev) => { ev.stopPropagation(); sel.current(l.id); });
      new maplibregl.Marker({ element: e, anchor: "left", offset: [-7, 0] }).setLngLat(l.ll).addTo(map);
      markers.current.set(l.id, e);
    }
    for (const r of data.roadLabels) {
      const e = document.createElement("div"); e.className = "map-road"; e.textContent = r.name;
      new maplibregl.Marker({ element: e, anchor: "center" }).setLngLat(r.ll).addTo(map);
    }
    /**
     * WP-X2 (X1-07): labels that overlap on screen (360 and 412 px phones) are hidden, least important first. Priority: the selected
     * place, then the nearest (straight-line distance from the site). A label is also hidden when its box leaves the map. The hidden
     * places stay in the place list, so none is lost; the category filter (`hidden`) is not touched.
     */
    const declutter = () => {
      const box = el.getBoundingClientRect();
      const cands: { el: HTMLElement; l: (typeof data.landmarks)[number]; rect: DOMRect | null }[] = [];
      for (const l of data.landmarks) {
        const e = markers.current.get(l.id);
        if (!e || e.hidden) continue;
        e.style.display = "";
        const dot = e.querySelector<HTMLElement>(".map-lm-dot"), nm = e.querySelector<HTMLElement>(".map-lm-name");
        let rect: DOMRect | null = null;
        if (dot && nm) {
          const a = dot.getBoundingClientRect(), b = nm.getBoundingClientRect();
          rect = new DOMRect(a.left, Math.min(a.top, b.top), b.right - a.left, Math.max(a.bottom, b.bottom) - Math.min(a.top, b.top));
        }
        cands.push({ el: e, l, rect });
      }
      const sel0 = selRef.current;
      const ordered = cands.slice().sort((x, y) => (x.l.id === sel0 ? -1 : 0) - (y.l.id === sel0 ? -1 : 0) || x.l.straightKm - y.l.straightKm);
      const placed: DOMRect[] = [];
      for (const c of ordered) {
        if (!c.rect) continue;
        const r = c.rect;
        const inside = r.left >= box.left + 4 && r.right <= box.right - 4 && r.top >= box.top + 4 && r.bottom <= box.bottom - 4;
        const clash = placed.some((q) => r.left < q.right + 4 && r.right + 4 > q.left && r.top < q.bottom + 4 && r.bottom + 4 > q.top);
        if (c.l.id === sel0 || (inside && !clash)) { placed.push(r); c.el.style.display = ""; }
        else c.el.style.display = "none";
      }
    };
    declutterNow.current = declutter;
    map.on("moveend", declutter);
    map.on("resize", declutter);
    map.on("load", () => {
      setState("ready");
      declutter();
      cbs.current.onReady?.();
      // From the camera's view above the site, settle into the map's own view once the clip has dissolved away.
      if (sky) arrive = window.setTimeout(() => (settled.current = true) && map.flyTo({ center: site, zoom: 14.2, pitch: 35, bearing: -10, padding: pad.current, duration: 2600, easing: ease, essential: true }), 480);
      else if (!reduce) map.flyTo({ center: site, zoom: 14.2, pitch: 35, bearing: -10, duration: 3400, easing: ease, essential: true });
    });
    map.on("error", () => setState((s0) => (s0 === "loading" ? "error" : s0)));
    map.on("click", () => sel.current(null));
    const mk = markers.current;
    return () => { window.clearTimeout(arrive); mapRef.current = null; mk.clear(); map.remove(); };
  }, [data, reduce]);

  // Back to the images: fly to the camera's view from above, then hand over.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !leave || state !== "ready") return;
    const cam = skyCamera(data.site, leave);
    let fired = false;
    const done = () => { if (!fired) { fired = true; cbs.current.onLeft?.(); } };
    map.stop(); settled.current = false;
    if (reduce) { map.jumpTo(cam); done(); return; }
    map.once("moveend", done);
    // Polish pass 2: the flight lasts as long as the distance it covers. An Escape soon after arrival finds the map still almost overhead;
    // a fixed 1.7 s flight then held a visibly still map for 1.7 s before the camera came back. 0.35 s when nearly there, 1.7 s from the street view.
    const c0 = map.project(map.getCenter()), c1 = map.project(cam.center);
    const db = Math.abs(((map.getBearing() - cam.bearing + 540) % 360) - 180);
    const far = Math.min(1, Math.max(Math.abs(map.getZoom() - cam.zoom) / 1.5, map.getPitch() / 35, db / 30, Math.hypot(c1.x - c0.x, c1.y - c0.y) / 300));
    const ms = Math.round(350 + 1350 * far);
    map.flyTo({ ...cam, duration: ms, easing: ease, essential: true });
    const t = window.setTimeout(done, ms + 900);
    return () => { window.clearTimeout(t); map.off("moveend", done); };
  }, [leave, state, data, reduce]);

  useEffect(() => {
    for (const [id, el] of markers.current) {
      const l = data.landmarks.find((x) => x.id === id);
      el.hidden = !!l && category !== "all" && l.cat !== category && id !== selected;
      el.classList.toggle("is-on", id === selected);
      el.setAttribute("aria-pressed", String(id === selected));
    }
    declutterNow.current?.();
  }, [category, selected, state, data]);

  // Fly to a landmark, framing it together with the site, and draw the straight line the distance is measured on.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || state !== "ready") return;
    const src = map.getSource("link") as maplibregl.GeoJSONSource | undefined;
    const l = data.landmarks.find((x) => x.id === selected);
    if (!l) { src?.setData({ type: "FeatureCollection", features: [] }); return; }
    src?.setData({ type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [data.site, l.ll] } }] });
    const b = new maplibregl.LngLatBounds(data.site, data.site).extend(l.ll);
    const cam = map.cameraForBounds(b, { padding: { ...pad.current, top: pad.current.top + 40, right: pad.current.right + 140 }, maxZoom: 15.5 });
    if (cam) map.flyTo({ ...cam, pitch: 25, bearing: map.getBearing(), duration: reduce ? 0 : 2200, easing: ease, essential: true });
  }, [selected, state, data, reduce]);

  const fBearing = facing?.bearing ?? null, fLabel = facing?.label ?? "";
  // The chosen home's view wedge (3.1): drawn from the site, with its label at the middle of the wedge; cleared when no home is chosen.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || state !== "ready") return;
    const src = map.getSource("view") as maplibregl.GeoJSONSource | undefined;
    if (fBearing === null) { src?.setData({ type: "FeatureCollection", features: [] }); return; }
    const w = wedge(data.site, fBearing);
    src?.setData({ type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [w.ring] } }] });
    const e = document.createElement("div"); e.className = "map-view-label"; e.dataset.testid = "map-view-label"; e.innerHTML = ""; const a = document.createElement("strong"); a.textContent = fLabel; const c = document.createElement("small"); c.textContent = "Approximate site orientation, not the view from this home"; e.append(a, c);
    const m = new maplibregl.Marker({ element: e, anchor: "center" }).setLngLat(w.mid).addTo(map);
    return () => { m.remove(); };
  }, [fBearing, fLabel, state, data]);

  useEffect(() => {
    pad.current = { top: 80, right: 60, left: insetLeft + 24, bottom: insetBottom + 24 };
    if (settled.current) mapRef.current?.setPadding(pad.current);
  }, [insetLeft, insetBottom]);

  return (
    <div className="locmap" data-testid="location" data-state={state} style={{ "--inset-bottom": `${insetBottom}px` } as React.CSSProperties}>
      <div ref={host} className="locmap-canvas" />
      {state === "loading" && <div className="explore-msg">Loading the map…</div>}
      {state === "error" && <div className="explore-msg">The map could not be shown on this device.</div>}
    </div>
  );
}
