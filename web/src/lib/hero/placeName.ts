/*
 * How the status line names where the camera is going (polish 2026-12-08, D2). The shot labels are short captions ("From the south",
 * "Neighbourhood", "Highway view"); after "Going to" they read badly ("Going to From the south…"). The phrase names the destination the
 * way the dock does: a side is "the south side", a gallery view is "the view from above" or "the neighbourhood view", Location is
 * "the location map".
 */
export interface PlaceLike { id: string; label?: string; role?: string; side?: string }

export const LOCATION_PLACE = "the location map";

const lcFirst = (s: string) => (/^[A-Z][a-z]/.test(s) && !/^(SG|Tower)\b/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

export function placeName(s: PlaceLike | null | undefined): string | null {
  if (!s) return null;
  if ((s.role === "hero" || s.role === "orbit") && s.side) return `the ${s.side} side`;
  const label = (s.label ?? "").trim();
  if (!label) return null;
  if (/^(from|looking)\b/i.test(label)) return `the view ${lcFirst(label)}`;
  if (/\bview$/i.test(label)) return `the ${lcFirst(label)}`;
  if (/^tower\b/i.test(label)) return label;
  return `the ${lcFirst(label)} view`;
}
