/*
 * Sprint 2/3: one place for "which way is that?". The model's plan frame has north up; the site's true north is 13.64 degrees away from it
 * (public/data/outlook.json, northOffsetDeg). A walker's plan heading plus that offset is the true bearing the view page already reports.
 */
export const NORTH_OFFSET_DEG = 13.64;
export const SIDE_BEARING: Record<string, number> = { north: 0, east: 90, south: 180, west: 270 };   // site frame; true bearing = + NORTH_OFFSET_DEG
const WINDS = ["north", "north-north-east", "north-east", "east-north-east", "east", "east-south-east", "south-east", "south-south-east",
  "south", "south-south-west", "south-west", "west-south-west", "west", "west-north-west", "north-west", "north-north-west"];
/** 16-point compass words for a true bearing in degrees. */
export const wind = (b: number): string => WINDS[Math.round((((b % 360) + 360) % 360) / 22.5) % 16]!;
/** The true bearing (whole degrees) of a heading measured in the model's plan frame (0 = plan north, 90 = plan east). */
export const trueBearing = (planHeadingDeg: number, north: number = NORTH_OFFSET_DEG): number => Math.round((((planHeadingDeg + north) % 360) + 360) % 360);

/** What each corner home faces, in words (one source for the plan sheet and the home card, so they always agree). */
export const FACING: Record<string, string> = {
  SE: "SG Highway (east) and the south", NE: "SG Highway (east) and the north", SW: "the west and the south", NW: "the west and the north",
};

/** The side a home's living room looks to (east for the 01 and 04 corners, west for 02 and 03) and its true bearing (side + the site's north offset). */
export function homeLook(corners: string[]): { side: "east" | "west"; bearing: number; word: string } {
  const side = (corners[0] ?? "SE").includes("E") ? "east" : "west";
  const bearing = trueBearing(SIDE_BEARING[side]!);
  return { side, bearing, word: wind(bearing) };
}
