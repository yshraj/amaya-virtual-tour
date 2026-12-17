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
    const o = shotObj.orbitSet, at = baseStop(shotObj);
    const t = window.setTimeout(() => {
      if (inLocation() || inTour()) return;
      // WP-L: the Location pull-up goes first (on a slow link it shares the queue with the gallery clips and the map files). The rest
      // follows once it has arrived, so the Location click never waits behind a gallery prefetch.
      const pull = at !== undefined ? loadClip(locClip(o, at)).catch(() => {}) : Promise.resolve();
      pull.then(() => {
        if (inLocation()) return;
        warmLocation();
        warmLocationMap();
        const urls: string[] = [];
        if (curStop) {
          for (const d of [1, -1] as Dir[]) { urls.push(turnClip(o, curStop.stop ?? 0, d, stops.length)); loadSidecar(nextStop(stops, curStop, d).id).then((sc) => maskFor(sc, data)).catch(() => {}); }
          for (const g of data.shots) if (g.role === "secondary" && g.orbitSet === o && g.hub === at) urls.push(flyClip(o, g.id));
        } else if (at !== undefined) urls.push(flyClip(o, shotObj.id, true));
        for (const u of urls) loadClip(u).catch(() => {});
      });
    }, 900);
    return () => window.clearTimeout(t);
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
