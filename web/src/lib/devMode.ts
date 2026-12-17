/*
 * Developer and test aids (window hooks, ?fx= bisect flags, model-variant URLs, experimental ?p7* toggles, the N5 tour switch, ?debug=transitions).
 *
 * They exist only in builds made with AMAYA_DEV_PAGES=1 (the test and audit builds); next.config.ts turns that into NEXT_PUBLIC_AMAYA_DEV_HOOKS=1 at
 * build time. A buyer build never contains the enabled path: the constant is inlined as false, so the hooks are not created and the parameters are
 * ignored, whatever the URL says. Pure constant, no DOM access.
 */
export const DEV_HOOKS: boolean = process.env.NEXT_PUBLIC_AMAYA_DEV_HOOKS === "1";

/** The query string developer aids may read: the real one in a developer build, empty in a buyer build. */
export function devSearch(): string {
  return DEV_HOOKS && typeof location !== "undefined" ? location.search : "";
}
