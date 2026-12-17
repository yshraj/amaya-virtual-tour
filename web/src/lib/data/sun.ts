import { NORTH_OFFSET_DEG } from "@/lib/data/bearing";

/*
 * W5 sun on the plan. An illustration of the sun's general direction, from the sun's path at the site's latitude (23 degrees north) around
 * the equinox. It is NOT a daylight study: windows, shading, the neighbouring buildings and the season are not modelled, and no room is
 * claimed to receive any light. The times are the exterior dial's presets, as approximate local solar times.
 */
export const SUN_LAT_DEG = 23;
export const SUN_PRESETS = [
  { key: "morning", label: "Morning", hour: 8 },
  { key: "day", label: "Day", hour: 12 },
  { key: "golden", label: "Golden", hour: 16.5 },
  { key: "sunset", label: "Sunset", hour: 18 },
  { key: "blue", label: "Blue hour", hour: 18.7 },
  { key: "night", label: "Night", hour: 22 },
] as const;
export type SunKey = (typeof SUN_PRESETS)[number]["key"];

/** Solar altitude and compass azimuth (0 = north, 90 = east) for a solar hour at declination 0 (the equinox). */
export function sunAt(hour: number, latDeg = SUN_LAT_DEG): { alt: number; az: number } {
  const rad = Math.PI / 180, phi = latDeg * rad, H = (hour - 12) * 15 * rad;
  const alt = Math.asin(Math.cos(phi) * Math.cos(H));
  // azimuth from north, clockwise: east before noon, west after
  const az = ((Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi)) / rad + 180) % 360 + 360) % 360;
  return { alt: alt / rad, az };
}

/** The sun for a preset: its true bearing and the heading on a plan whose up is the site's +y (13.64 degrees east of north); null below the horizon. */
export function sunForPreset(key: SunKey): { bearing: number; planHeading: number; alt: number } | null {
  const p = SUN_PRESETS.find((x) => x.key === key)!;
  const { alt, az } = sunAt(p.hour);
  if (alt <= 0) return null;
  return { bearing: Math.round(az), planHeading: ((az - NORTH_OFFSET_DEG) % 360 + 360) % 360, alt: Math.round(alt) };
}
