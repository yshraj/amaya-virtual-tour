// P7-D5: pure logic for the guided journey on the pilot route. No DOM, no React.
// The scroll track has three zones: a start stop, the walk, and an end stop. Stops are the panorama (Tour2 engine); the walk is the
// D4 scrub player over the recorded segment. Every route fact (stops, names, the room after the end, headings, field of view) is read
// from the data (pilotManifest.ts); only the look pitch is a constant, from the INT walk schema (not in the data file yet).
import { keyProgress, clamp01 } from "@/lib/walk/motion";
import type { FrameMode } from "@/lib/walk/modes";
import { PILOT_HEADINGS, PILOT_ROUTE, PILOT_VFOV } from "@/components/walk/pilotManifest";

export type Zone = "start" | "walk" | "end";
/** Fraction of the scroll track held by each stop (the rest is the walk). */
export const STOP_ZONE = 0.08;
/** The route, read from the data. Names are the display names in web/public/data/tours/simplex2.json. */
export const PILOT = {
  from: PILOT_ROUTE.from,
  to: PILOT_ROUTE.to,
  fromName: PILOT_ROUTE.fromName,
  toName: PILOT_ROUTE.toName,
  /** The room after the end stop along the link graph (the data's end_links). */
  nextId: PILOT_ROUTE.nextId,
  nextName: PILOT_ROUTE.nextName,
  /** Vertical look of the recorded walk (INT WALK_SCHEMA: -8 deg); the engine's portrait default is overridden at handover. */
  pitch: -8,
  /** Vertical field of view of the recorded walk (walk-simplex.json vfov_deg). Portrait panoramas use 1.25 x view.fov. */
  camFov: PILOT_VFOV,
};

export const JOURNEY_MODES: readonly JourneyMode[] = ["native", "swipe", "dissolve"];
export type JourneyMode = Extract<FrameMode, "native" | "swipe" | "dissolve">;

export function zoneOf(p: number, stop = STOP_ZONE): Zone {
  if (p <= stop) return "start";
  if (p >= 1 - stop) return "end";
  return "walk";
}

/** Zone with hysteresis (walk audit A3): a stop is left only once the scroll is this far past its edge, so a small reverse scroll
 *  at a stop edge does not flip the zone (and re-cut the panorama) on every wiggle. */
export const ZONE_HYSTERESIS = 0.015;
export function zoneWithHysteresis(prev: Zone, p: number, stop = STOP_ZONE, hyst = ZONE_HYSTERESIS): Zone {
  if (prev === "start" && p <= stop + hyst) return "start";
  if (prev === "end" && p >= 1 - stop - hyst) return "end";
  return zoneOf(p, stop);
}

/** Progress through the walk (0..1), or 0 / 1 at the stops. Drives the scrub player and the progress line. */
export function walkProgressOf(p: number, stop = STOP_ZONE): number {
  return clamp01((clamp01(p) - stop) / (1 - 2 * stop));
}

/** Scroll progress (0..1 of the track) for a walk progress (0..1). */
export function scrollProgressOf(walkP: number, stop = STOP_ZONE): number {
  return stop + clamp01(walkP) * (1 - 2 * stop);
}

/**
 * Keyboard. In the walk every arrow, PageUp/PageDown, Home and End move the scroll position. At a stop the arrows keep the
 * panorama's own look (Tour2View onKeyLook); PageUp/PageDown, Home and End walk. Returns the new scroll progress or null.
 */
export function nextScrollProgress(key: string, p: number, zone: Zone): number | null {
  const arrows = key === "ArrowUp" || key === "ArrowDown" || key === "ArrowLeft" || key === "ArrowRight";
  if (zone !== "walk" && arrows) return null;
  return keyProgress(key, p, [0, 1]);
}

/** Dissolve mode (no track): PageDown and End go to the end stop, PageUp and Home to the start stop. */
export function fadeZoneForKey(key: string): Zone | null {
  if (key === "PageDown" || key === "End") return "end";
  if (key === "PageUp" || key === "Home") return "start";
  return null;
}

/** Stop the walk ends at (the panorama node). */
export function stopNode(zone: Exclude<Zone, "walk">): string {
  return zone === "start" ? PILOT.from : PILOT.to;
}

/** Zone for a panorama node, or null when the node is not one of the two stops (the journey then steps aside). */
export function zoneForNode(node: string | null): Exclude<Zone, "walk"> | null {
  if (node === PILOT.from) return "start";
  if (node === PILOT.to) return "end";
  return null;
}

/** The look heading at a stop, from the data (the walk's own heading_start / heading_end). */
export function stopHeading(zone: Exclude<Zone, "walk">): number {
  return zone === "start" ? PILOT_HEADINGS.start : PILOT_HEADINGS.end;
}

export interface JourneyConfig { mode: JourneyMode; metrics: boolean; device: string }

/** URL switches: walkmode=native|swipe|dissolve (default native), p7metrics=1 (metrics overlay), device=<label>. Unknown values fall back. */
export function readJourneyConfig(search: string): JourneyConfig {
  const q = new URLSearchParams(search);
  const m = q.get("walkmode");
  const mode: JourneyMode = m === "swipe" || m === "dissolve" ? m : "native";
  return { mode, metrics: q.get("p7metrics") === "1", device: q.get("device") ?? "emulation" };
}

/** Text for the ARIA live region at a stop or at a mode change (not on every frame). */
export function announceFor(zone: Zone, mode: JourneyMode): string {
  if (zone === "start") return `${PILOT.fromName}. Start of the walk to ${PILOT.toName}.`;
  if (zone === "end") return `${PILOT.toName}. End of the recorded walk.`;
  return mode === "dissolve" ? "" : `Walking to ${PILOT.toName}.`;
}

/** Heading text (the stage's heading; visually hidden, focused at each stop). */
export function headingFor(zone: Zone): string {
  if (zone === "start") return PILOT.fromName;
  if (zone === "end") return PILOT.toName;
  return `Walking to ${PILOT.toName}`;
}

/**
 * The visible caption. Only the dissolve is labelled on screen (honesty: the walk is not played); the native walk shows
 * no caption, so the cinematic view keeps one Next cue and the context line. Empty string = no caption.
 */
export function captionFor(zone: Zone, mode: JourneyMode): string {
  if (mode !== "dissolve") return "";
  if (zone === "walk") return "Shown as a dissolve between the two stops (the walk is not played).";
  if (zone === "start") return `Start of the walk. The next room, ${PILOT.toName}, is shown as a dissolve.`;
  return "End of the walk. Next room is shown as a dissolve.";
}

/** Next line: names the next room; at the end stop it is the real link, never an invented stop. */
/** An empty label means there is no cue to show (the end stop with no real link). */
export function nextLineFor(zone: Zone): { label: string; target: "walk" | "link" } {
  if (zone === "start") return { label: `Next room: ${PILOT.toName}`, target: "walk" };
  if (zone === "end") return { label: PILOT.nextName ? `Next room: ${PILOT.nextName}` : "", target: "link" };
  return { label: `Next room: ${PILOT.toName}`, target: "walk" };
}

/** A touch fling can move the track by at most this fraction of its scrollable length (about one beat of the walk). */
export const MAX_FLING_FRACTION = 0.1;
/** The fling covers this much time at the release speed, then stops (ms). */
export const FLING_MS = 260;

/**
 * Touch gesture axis. Before 8 px of travel the gesture is undecided (null). In the walk a vertical gesture scrolls the track and
 * a horizontal one does nothing. At a stop a vertical gesture scrolls the track (walks in) and a horizontal one drags the panorama.
 */
export function gestureAxis(dx: number, dy: number, zone: Zone): "v" | "h" | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return null;
  if (zone === "walk") return "v";
  return Math.abs(dy) >= Math.abs(dx) ? "v" : "h";
}

/**
 * Momentum after a touch release: the scroll distance (px) for a release speed (px per ms, positive = scroll down the track).
 * The fling is clamped to MAX_FLING_FRACTION of the scrollable length, so one flick can move at most about one beat.
 */
export function flingDistance(velocityPxPerMs: number, scrollable: number): number {
  const max = MAX_FLING_FRACTION * Math.max(0, scrollable);
  const raw = velocityPxPerMs * FLING_MS;
  return Math.max(-max, Math.min(max, raw));
}
