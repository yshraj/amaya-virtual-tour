/*
 * The presenter asks the live walk to go to a stop. The walk may not be up yet when the step starts (it downloads after the step begins), so a request that finds
 * no listener is kept for a short while and the walk takes it as soon as it is live. Module state only; nothing is stored.
 */
let pending: { node: string; at: number } | null = null;
export const requestWalk = (node: string | null) => { pending = node ? { node, at: Date.now() } : null; };
/** The kept request if it is still fresh (default 30 s), and forget it. */
export function takeWalkRequest(maxAgeMs = 30_000): string | null {
  const p = pending; pending = null;
  return p && Date.now() - p.at <= maxAgeMs ? p.node : null;
}
