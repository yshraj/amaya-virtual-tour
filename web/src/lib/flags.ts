/*
 * Phase 7 feature flags (P7-A1). Every Phase 7 behaviour sits behind its own flag, and every flag is OFF by default.
 *
 * - A flag is on when its query key is present with the value `1`, `true` or nothing (`?p7ui`). Any other value (including `0`) is off.
 * - `?p7=0` is the master kill-switch: it forces every Phase 7 flag off, whatever else is in the URL. Only `p7=0` has this meaning.
 * - The N5 walkthrough switch (`?tour=n5`) stays in lib/tour2/flags.ts and is re-exported here unchanged.
 *
 * Pure: takes the query string, so it can be tested without a browser. Nothing is wired to these flags yet (P7-A1 changes no behaviour).
 */
import { DEV_HOOKS } from "@/lib/devMode";
export { tourEngine, type TourKind } from "@/lib/tour2/flags";

export const P7_FLAGS = ["p7media", "p7orch", "p7hl", "p7ui", "p7sel", "p7nav", "p7walk"] as const;
export type P7Flag = (typeof P7_FLAGS)[number];
export type P7Flags = Record<P7Flag, boolean>;

const ON_VALUES = new Set(["1", "true", ""]);

/** Only `p7walk` (guided walk on/off) is a supported buyer parameter. The others are experiments and are honoured in developer builds only (src/lib/devMode.ts). */
const BUYER_FLAGS: ReadonlySet<P7Flag> = new Set<P7Flag>(["p7walk"]);

export function p7Flags(search: string): P7Flags {
  const q = new URLSearchParams(search);
  const out = Object.fromEntries(P7_FLAGS.map((f) => [f, false])) as P7Flags;
  if (q.get("p7") === "0") return out;
  for (const f of P7_FLAGS) {
    if (!DEV_HOOKS && !BUYER_FLAGS.has(f)) continue;
    if (q.has(f)) out[f] = ON_VALUES.has(q.get(f) ?? "");
  }
  return out;
}
