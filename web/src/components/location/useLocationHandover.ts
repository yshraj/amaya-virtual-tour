"use client";

import { useCallback, useEffect, useRef, type MutableRefObject } from "react";
import { LOCATION, baseStop, loadClip, locClip, reverseClip, skyView } from "@/lib/hero/orbit";
import type { MoveEngine } from "@/lib/hero/moveEngine";
import { CLIP_WAIT_MS, skyRect, timeout } from "@/lib/hero/moveGeometry";
import { setMoveStatus } from "@/lib/hero/moveStatus";
import { placeName } from "@/lib/hero/placeName";
import type { AmayaData, HeroSidecar, Shot } from "@/lib/data/useAmaya";
import type { ViewMode } from "@/lib/state/store";
import type { Rect } from "@/components/hero/OrbitTurn";
import type { IdMask } from "@/lib/hero/idMask";

/**
 * Images <-> Location hand-over. Images -> Location: the camera pulls up through the clouds to a view straight down, and the map takes
 * over at that scale. Location -> Images: the map flies to the camera's view from above, the camera fades in and comes down to the side
 * it left. The map and aerial states live in the move engine (its runner draws the hand-over clips); this hook owns the logic.
 */
export function useLocationHandover(a: {
  eng: MoveEngine; mode: ViewMode; data: AmayaData | null | undefined; shotObj: Shot | undefined; stops: Shot[]; reduceMotion: boolean;
  mainRef: MutableRefObject<HTMLElement | null>; locViewRef: MutableRefObject<"map" | "aerial">; modeRef: MutableRefObject<ViewMode>;
  shotRef: MutableRefObject<Shot | undefined>; setLocView: (v: "map" | "aerial") => void; setView: (v: ViewMode) => void; goShot: (s: Shot) => void;
  rectFor: (sc: HeroSidecar, m: IdMask, target: Shot, vw: number, vh: number) => Rect;
}) {
  const { eng, mode, data, shotObj, stops, reduceMotion, mainRef, locViewRef, modeRef, shotRef, setLocView, setView, goShot, rectFor } = a;
  const { busy, pending, returning, setLeaving, mapReadyRef, mapReady, endLoad, jumpTo, push, act } = eng;
  /** Images -> Location: the camera pulls up through the clouds to a view straight down; the map takes over at that scale. */
  /** WP-T3 (Q3): the gallery view the buyer left from (null for a side view), so the return can come back to it. */
  const chosenRef = useRef<Shot | null>(null);
  const goLocation = () => {
    if (mode === "location" && !busy.current) return;
    chosenRef.current = shotObj && shotObj.stop === undefined ? shotObj : null;
    setLocView("map");                            // the pull-up always hands over to the map
    act({ kind: "location" });
  };
  /** Location -> Images: the map flies to the camera's view from above, the camera fades in and comes down to the side it left. */
  const returnStop = shotObj ? (shotObj.stop !== undefined ? shotObj : stops.find((x) => x.stop === baseStop(shotObj))) ?? stops[0] : stops[0];
  const leaveNow = () => {
    if (modeRef.current !== "location") return;
    const el = mainRef.current, ret = returnStop;
    if (reduceMotion || !data || !el || !ret?.orbitSet || ret.stop === undefined) {
      // WP-L (T3-10): without motion, the return still lands on the gallery view the buyer left from (no move, no hero fallback)
      const back = chosenRef.current ?? (ret?.stop === undefined ? null : ret);
      chosenRef.current = null;
      if (back && shotRef.current?.id !== back.id) goShot(back);
      setView("hero");
      return;
    }
    busy.current = true;
    // Polish D3: the press is answered at once. The way-back clip and the camera's data load first (about 0.3-2 s), and the map used to
    // sit unchanged meanwhile; the status line now names where the camera is going from the first frame (cleared when it lands).
    setMoveStatus({ phase: "preparing", destinationLabel: placeName(chosenRef.current ?? ret) });
    const vw = el.clientWidth, vh = el.clientHeight, url = locClip(ret.orbitSet, ret.stop, true);
    Promise.race([Promise.all([loadClip(url), endLoad(ret)]), timeout(CLIP_WAIT_MS)]).then(([src, { sc, m }]) => {
      const [W, H] = sc.size, from = skyRect(W, H, vw, vh);
      returning.current = { src, url, from, to: rectFor(sc, m, ret, vw, vh), target: ret.id, origin: LOCATION, entry: "fade", hold: !!pending.current, sc, m,
        afterShot: chosenRef.current ?? undefined };
      setMoveStatus({ phase: "moving" });          // D3: loaded, the way back starts (the map flies first, then the camera comes down)
      chosenRef.current = null;
      if (shotRef.current?.id !== ret.id) goShot(ret);
      loadClip(reverseClip(url)).catch(() => {});
      // from the map: fly it to the camera's view first; from the aerial view (no map on screen): the camera fades straight in
      // WP-X2: only a map that is still on screen can fly back; otherwise (the buyer already left Location) the hand-back plays now
      if (locViewRef.current === "map" && mapReadyRef.current && modeRef.current === "location") setLeaving(skyView(ret.orbitSet!, from.width)); else onMapLeft();
    }).catch(() => { setMoveStatus({ phase: "idle", destinationLabel: null }); jumpTo(ret.id); });
  };
  const onMapLeft = useCallback(() => { const r = returning.current; returning.current = null; if (r) push({ ...r, hold: r.hold || !!pending.current }); }, [push]);
  const leaveLocation = () => act({ kind: "images" });
  const setMode = (v: ViewMode) => (v === "location" ? goLocation() : leaveLocation());

  // WP-L: the way-back clip is warmed only once the map is on screen, so a deep link does not download it before the map.
  // Polish pass 2: warmed 300 ms after the map (was 1.5 s), with the camera's data too: an early Escape used to hold the map still for ~2 s.
  useEffect(() => {
    if (mode !== "location" || !mapReady || reduceMotion || !returnStop?.orbitSet || returnStop.stop === undefined) return;
    const t = window.setTimeout(() => {
      loadClip(locClip(returnStop.orbitSet!, returnStop.stop!, true)).catch(() => {});
      endLoad(returnStop).catch(() => {});
    }, 300);
    return () => window.clearTimeout(t);
  }, [mode, mapReady, reduceMotion, returnStop, endLoad]);

  return { goLocation, leaveNow, onMapLeft, setMode };
}
