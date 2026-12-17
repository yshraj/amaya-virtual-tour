/*
 * W3: how the lift knows the buyer chose "Step inside" (the building view's one clear action, data-testid "walk-cta"). The button belongs to the experience, not to this layer, and
 * a deep link, a refresh, a plan room ("Step inside here: Bedroom 2") and the presenter all open the walk without it, so the lift listens for that one press (capture phase, one
 * listener for the page's life) and remembers it for a short while. The walk layer asks once it exists (peek, never consuming: a development double mount asks twice) and takes
 * the request when the ride actually starts. Once per session: the ride is not replayed on every home the buyer opens (a "Replay the lift" control is in the walk).
 */
const WINDOW_MS = 15000, PLAYED_KEY = "amaya:lift-played";
let requestedAt = 0, armed = false, captured: string | null = null;

export function armLiftRequests(): void {
  if (armed || typeof document === "undefined") return;
  armed = true;
  // the address is rewritten from the selection's own keys on the first step, which drops `lift`: read it once, at page load, before that happens
  try { captured = new URLSearchParams(window.location.search).get("lift"); } catch { captured = null; }
  document.addEventListener("click", (e) => {
    const t = e.target as Element | null;
    const b = t?.closest?.("[data-testid=walk-cta]");
    if (b && b.getAttribute("aria-disabled") !== "true") requestedAt = Date.now();
  }, true);
}
export function liftRequested(now = Date.now()): boolean { return requestedAt > 0 && now - requestedAt <= WINDOW_MS; }
export function takeLiftRequest(): void { requestedAt = 0; }
export function liftPlayed(): boolean { try { return sessionStorage.getItem(PLAYED_KEY) === "1"; } catch { return false; } }
export function markLiftPlayed(): void { try { sessionStorage.setItem(PLAYED_KEY, "1"); } catch { /* storage blocked: the ride may play again */ } }
/** The lift parameter as the page was opened with (or as the address has it now): "0" no ride, "1" always, else null. Returned as a search string for shouldPlayLift. */
export function liftSearch(): string {
  const now = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("lift");
  const v = now ?? captured; return v === null ? "" : `?lift=${encodeURIComponent(v)}`;
}
