/* Which indicative views a home gets, and which floor band it is in. Pure; shared by the view page and Compare homes (moved from OutlookSheet.tsx, unchanged). */
import type { UnitInfo } from "@/lib/data/register";

/** The sides a home gets a view for, living-room side first. */
export function outlookSides(u: UnitInfo): string[] {
  const c = u.corners[0] ?? "SE";
  const main = c.includes("E") ? "east" : "west";
  const end = c.includes("S") ? "south" : "north";
  const open = (u.tower === "A" && end === "south") || (u.tower === "C" && end === "north");
  return open ? [main, end] : [main];
}
export function bandFor(level: number): string { return level <= 10 ? "low" : level <= 20 ? "mid" : "high"; }
