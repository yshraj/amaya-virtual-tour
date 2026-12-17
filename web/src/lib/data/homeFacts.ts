/*
 * Type-level facts that more than one screen shows, kept in one place so they cannot drift apart: the official super built-up area per home type
 * (as published; carpet areas are not published) and the plain sun sentence per corner (the plan sheet's). Nothing here is measured per home.
 * Moved from CompareTypes.tsx, Story.tsx and PlanSheet.tsx with the wording unchanged (tests/unit/homeFacts.test.ts guards it).
 */
export const TYPE_AREA = { simplex: "2,627 sq ft", duplex: "5,369 sq ft", skyvilla: "5,946 sq ft" } as const;
export type AreaKey = keyof typeof TYPE_AREA;

/** Sun on the living-room side and the end side, from the sun's path at this latitude (23° N); general, not a sun-hours study. */
export const SUN_BY_CORNER: Record<string, string> = {
  SE: "Morning sun on the highway side; the south side has sun through the middle of the day for most of the year.",
  NE: "Morning sun on the highway side; the north side has little direct sun.",
  SW: "Afternoon and evening sun on the west side; the south side has sun through the middle of the day for most of the year.",
  NW: "Afternoon and evening sun on the west side; the north side has little direct sun.",
};
