"use client";

import { useEffect } from "react";
import { loadSidecar, type AmayaData, type Shot } from "@/lib/data/useAmaya";
import { maskFor } from "@/lib/hero/assets";
import { abortWarmClips, baseStop, flyClip, locClip, nextStop, turnClip, warmClip as loadClip, type Dir } from "@/lib/hero/orbit";
import { useSelectionStore } from "@/lib/state/store";
import { warmLocation } from "@/lib/data/location";
import { warmLocationMap } from "@/lib/location/warm";
import { mediaIntentOnlyNow } from "@/lib/media/policy";

/** WP-L: no optional prefetch when the buyer asked to save data or the link is 2G (the current clip still plays). */
export function prefetchAllowed(): boolean {
  if (typeof navigator === "undefined") return true;
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (!c) return true;
  return !c.saveData && c.effectiveType !== "2g" && c.effectiveType !== "slow-2g";
}

/**
 * Audit 2026-12-17: how much optional prefetch the link and device can afford. "adjacent": only the two neighbouring clips (3G link or a
 * device with 4 GB or less); "full": also the second hop and the Location and gallery clips; "none": Save-Data or 2G.
 */
export function prefetchTier(): "none" | "adjacent" | "full" {
  if (!prefetchAllowed() || typeof navigator === "undefined") return prefetchAllowed() ? "full" : "none";
  const n = navigator as Navigator & { connection?: { effectiveType?: string }; deviceMemory?: number };
  if (n.connection?.effectiveType === "3g" || (n.deviceMemory !== undefined && n.deviceMemory <= 4)) return "adjacent";
  return "full";
}
/** WP-L: while Location is open nothing else is prefetched; the map and its own clips take the link (deep link, step 4). */
const inLocation = () => useSelectionStore.getState().view === "location";
/** WP-X2 (perf): on a walkthrough link the exterior's neighbour clips (2.3 MB each) and location files are not needed until the buyer
 *  leaves the walkthrough; warming them competed with the first room's tiles on the link (L-03). */
const inTour = () => useSelectionStore.getState().view === "tour";

/**
 * P7-A3 (?p7media): run `handler` for the element under the pointer whenever the pointer moves onto a new element. Clips are warmed
 * only from here, so nothing is fetched before the buyer points at the control that would use it. Returns the cleanup.
 */
function onPointerIntent(handler: (el: Element) => void): () => void {
  const fn = (e: Event) => { if (e.target instanceof Element) handler(e.target); };
  document.addEventListener("pointerover", fn, { passive: true });
  return () => document.removeEventListener("pointerover", fn);
}

/** Preload both neighbours (clip, camera, pick mask) so a turn starts at once.
 *  ?p7media: the sidecar and mask still load on settle, but a neighbour clip loads only when its Turn button is hovered. */
export function usePreloadNeighbours(data: AmayaData | null | undefined, curStop: Shot | undefined, stops: Shot[], reduceMotion: boolean) {
  const view = useSelectionStore((s) => s.view);   // WP-X2: re-run when the walkthrough is left (the warm-up was skipped while in it)
  useEffect(() => {
    if (inTour()) abortWarmClips();   // 2026-12-11: the live walk is loading; clips still downloading for the exterior would only compete with it
    if (!data || !curStop || stops.length < 2 || !curStop.orbitSet || inLocation() || inTour() || !prefetchAllowed()) return;
    const o = curStop.orbitSet, at = curStop.stop ?? 0, n = stops.length;
    const intentOnly = mediaIntentOnlyNow();
    for (const d of [1, -1] as Dir[]) {
      const nb = nextStop(stops, curStop, d);
      if (!reduceMotion && !intentOnly) loadClip(turnClip(o, at, d, n)).catch(() => {});
      loadSidecar(nb.id).then((sc) => maskFor(sc, data)).catch(() => {});
    }
    if (!intentOnly || reduceMotion) return;
    return onPointerIntent((el) => {
      const btn = el.closest(".orbit-btn");
      const label = btn?.getAttribute("aria-label") ?? "";
      const d: Dir | null = label.startsWith("Turn left") ? -1 : label.startsWith("Turn right") ? 1 : null;
      if (d === null || inLocation() || inTour() || !prefetchAllowed()) return;
      loadClip(turnClip(o, at, d, n)).catch(() => {});
    });
  }, [data, curStop, stops, reduceMotion, view]);
}

/**
 * The ranked warm-up that runs once a view has settled (see usePreloadSettled). Resolves when the chain has finished or `stale()` turned true.
 * Exported so the order of the requests can be tested without React.
 */
export async function warmSettled(a: { data: AmayaData; shotObj: Shot; curStop: Shot | undefined; stops: Shot[]; tier: "none" | "adjacent" | "full"; stale: () => boolean }): Promise<void> {
  const { data, shotObj, curStop, stops, tier, stale } = a;
  const o = shotObj.orbitSet!, at = baseStop(shotObj), n = stops.length;
  if (tier === "none") return;
  if (curStop) await Promise.all(([1, -1] as Dir[]).map((d) => loadClip(turnClip(o, curStop.stop ?? 0, d, n)).catch(() => {})));
  if (stale()) return;
  if (tier === "full" && at !== undefined) await loadClip(locClip(o, at)).catch(() => {});
  if (stale()) return;
  if (tier === "full") { warmLocation(); warmLocationMap(); }
  const urls: string[] = [];
  if (curStop) {
    const s0 = curStop.stop ?? 0;
    if (tier === "full") for (const d of [1, -1] as Dir[]) urls.push(turnClip(o, (s0 + d + n) % n, d, n));   // the second hop, on from each neighbour
    for (const d of [1, -1] as Dir[]) loadSidecar(nextStop(stops, curStop, d).id).then((sc) => maskFor(sc, data)).catch(() => {});
    if (tier === "full") for (const g of data.shots) if (g.role === "secondary" && g.orbitSet === o && g.hub === at) urls.push(flyClip(o, g.id));
  } else if (at !== undefined && tier === "full") urls.push(flyClip(o, shotObj.id, true));
  for (const u of urls) { if (stale()) return; await loadClip(u).catch(() => {}); }   // one at a time, in rank order
}
/**
 * Preload what the next press is likely to need, once the view has settled: both neighbours (clip, camera, pick mask),
 * the way out to the gallery views on this side, and the way back from a gallery view.
 * WP-L: after 3 s on a view the Location pull-up clip, the map code and both location files are warmed too, so the
 * Location click starts at once and the map is ready when the clip ends. Skipped on Save-Data or 2G.
 * ?p7media: nothing here runs on settle. Hovering the Location mode button warms the pull-up clip, the map code and the location files.
 */
export function usePreloadSettled(data: AmayaData | null | undefined, shotObj: Shot | undefined, curStop: Shot | undefined, stops: Shot[],
  reduceMotion: boolean, moving: boolean, readyCam: string | null) {
  const view = useSelectionStore((s) => s.view);   // WP-X2: re-run when the walkthrough is left
  useEffect(() => {
    if (!data || !shotObj?.orbitSet || reduceMotion || moving || readyCam !== shotObj.id || inTour() || !prefetchAllowed()) return;
    if (mediaIntentOnlyNow()) return;
    let off = false;   // the effect was cleaned up (the buyer moved on): a chain still running must not start more downloads
    const stale = () => off || inLocation() || inTour();
    const t = window.setTimeout(() => {
      if (stale()) return;
      // 2026-12-17: ranked, one tier at a time. 1) both neighbours (a turn is the likeliest next press), 2) the Location pull-up,
      // 3) the second hop (the far side is two turns away) and the gallery clips. Before, the pull-up and gallery clips were requested while the
      // neighbours were still downloading, and on a 1.6 Mbit link they shared the bandwidth (the East to West click waited behind them).
      void warmSettled({ data, shotObj, curStop, stops, tier: prefetchTier(), stale });
    }, 900);
    return () => { off = true; window.clearTimeout(t); };
  }, [data, shotObj, curStop, stops, reduceMotion, moving, readyCam, view]);

  // P7-A3 (?p7media): the Location intent. Hovering the Location mode button warms its pull-up clip, the map code and the data.
  useEffect(() => {
    if (!data || !shotObj?.orbitSet || reduceMotion || inTour() || !mediaIntentOnlyNow()) return;
    const o = shotObj.orbitSet, at = baseStop(shotObj);
    return onPointerIntent((el) => {
      const mode = el.closest(".mode");
      if (!mode || mode.textContent?.trim() !== "Location" || inLocation()) return;
      warmLocation();
      warmLocationMap();
      if (at !== undefined) loadClip(locClip(o, at)).catch(() => {});
    });
  }, [data, shotObj, reduceMotion, view]);
}
