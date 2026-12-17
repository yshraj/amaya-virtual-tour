import { p7Flags } from "@/lib/flags";

/**
 * Sprint 2026-12-04: should the scroll walk (the guided journey) run without ?p7walk=1?
 * Redesign (2026-12-03): the scroll walk is now the primary walkthrough (default ON). The button-based classic explorer is kept, intact, as the
 * fallback: NEXT_PUBLIC_AMAYA_WALK_DEFAULT=0 builds with it as the default, and ?p7walk=0 or ?p7=0 select it on any build.
 */
export const WALK_DEFAULT = process.env.NEXT_PUBLIC_AMAYA_WALK_DEFAULT !== "0";

export function walkEnabled(search: string): boolean {
  if (p7Flags(search).p7walk) return true;
  if (!WALK_DEFAULT) return false;
  const q = new URLSearchParams(search);
  return q.get("p7") !== "0" && !q.has("p7walk");
}
