"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type DatumSpec, type LeaderSpec, type SlotStyle, type StillTarget } from "@/components/hero/RegisteredStill";
import { datumFor } from "@/lib/hero/datum";
import type { Rect } from "@/components/hero/OrbitTurn";
import { LOCATION, loadClip } from "@/lib/hero/orbit";
import Dialog from "@/components/ui/Dialog";
import type { AerialData } from "@/components/location/AerialView";
import { useLocationData } from "@/lib/data/location";
import { homeLook } from "@/lib/data/bearing";
import Presenter from "@/components/presenter/Presenter";
import KioskIdle from "@/components/presenter/KioskIdle";
import { clearCompare } from "@/lib/data/compareState";
import { buildPresenterScript, PRESENTER_TOWERS, presenterHome, type PresenterTower } from "@/lib/presenter/script";
import { loadSidecar, orbitStops, resolveShot, useAmaya, type HeroSidecar, type Shot } from "@/lib/data/useAmaya";
import { cropRect, focusCrop, selectionFocus, slotBox, zoomCrop, type Crop, type IdMask } from "@/lib/hero/idMask";
// --- P7-E1 --- home -> walkthrough bridge (behind ?p7walk; ?p7=0 forces it off)
import WalkBridge from "@/components/walk/WalkBridge";
import { useWalkBridge, type BridgeGeometry } from "@/components/walk/useWalkBridge";
import { doorBadge, windowPushK } from "@/lib/walk/bridge";
import { PILOT } from "@/components/walk/journeyLogic";
import { walkEnabled } from "@/lib/walk/walkDefault";
import type { UnitInfo } from "@/lib/data/register";
import { isSelectable, normaliseSelection, tourFor } from "@/lib/data/rules";
import { hydrateSelectionFromUrl, noteRestShot, replaceSelection, syncSelectionToUrl, useSelectionStore, type Selection, type TowerId, type ViewMode } from "@/lib/state/store";
import LocationPanel from "@/components/panel/LocationPanel";
import { HomeView, Overview, TowerView } from "@/components/panel/SelectionPanels";
import ViewDock from "@/components/experience/ViewDock";
import TimeScrubber from "@/components/experience/TimeScrubber";
import WalkCta from "@/components/experience/WalkCta";
import Enquire from "@/components/panel/Enquire";
import HomeFinder from "@/components/finder/HomeFinder";
import { activeFinderFilters, useFinderState } from "@/lib/data/finderState";
import { filtersKey, matchCounts, matches } from "@/lib/data/finder";
import type { TowerLabel } from "@/components/hero/RegisteredStill";
import { announcement, tooltipText } from "@/components/experience/text";
import { HoverTip } from "@/components/experience/HoverTip";
import { ContextBar, TopBar, ViewControls, useKeyPlan, type Crumb } from "@/components/experience/Controls";
import ExperienceShell from "@/components/experience/ExperienceShell";
import ExperienceStage, { ExperienceOverlays } from "@/components/experience/ExperienceStage";
import { forgetArrival, useOpening } from "@/components/experience/useOpening";
import { arrivalSetFor, atLandingView } from "@/lib/media/policy";
import { VISIBLE_PX, loadVisibility, maskFor, useViewport } from "@/lib/hero/assets";
import { useMoveEngine } from "@/lib/hero/moveEngine";
import { CLIP_WAIT_MS } from "@/lib/hero/moveGeometry";
// --- debug:transitions start (WP-01) ---
import { DRIVE_MODE } from "@/lib/hero/moveEngine";
import { DEBUG_TRANSITIONS, dbgClear, dbgEvent, dbgEvents } from "@/lib/debug/transitions";
// --- debug:transitions end (WP-01) ---
import { useTimeOfDay } from "@/components/experience/useTimeOfDay";
import { usePreloadNeighbours, usePreloadSettled } from "@/lib/hero/preload";
import { useLocationHandover } from "@/components/location/useLocationHandover";
import { useMoveInput } from "@/components/experience/useMoveInput";
import { useOverlayIntents } from "@/components/experience/useOverlayIntents";
import { useSelection } from "@/components/experience/useSelection";
import { useBackNavigation } from "@/components/experience/navigation";

export default function Experience() {
  const { data, error } = useAmaya();
  const sel = useSelectionStore();
  const set = useSelectionStore((s) => s.setSelection);
  const vp = useViewport();
  const shotObj = data && vp ? resolveShot(data.shots, sel.shot, vp.orientation) : undefined;
  const shot = shotObj?.id ?? null;
  // The still and its pick mask are swapped together, so the crop never jumps when the mask arrives.
  const [shown, setShown] = useState<{ sidecar: HeroSidecar; mask: IdMask } | null>(null);
  const [hover, setHover] = useState<{ t: StillTarget; x: number; y: number } | null>(null);
  const [hoverFloor, setHoverFloor] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [dialog, setDialog] = useState<null | "credits" | "enquire">(null);
  // "Find a home" is a pane over the images (not a URL state): it closes on any selection, on Towers and on Escape (browser Back leaves to the previous place).
  const [finder, setFinder] = useState(false);
  // ?tour=n5 keeps the N5 walkthrough (read once: the store rewrites the query string on every change)
  const [search, setSearch] = useState("");
  useEffect(() => { setSearch(window.location.search); }, []);
  const [sheet, setSheet] = useState<"peek" | "full">("peek");
  const arrive = useOpening(vp ? (vp.orientation === "portrait" ? "P" : "L") : null);
  const { opening, arrival, begin: beginOpening } = arrive;
  const toastTimer = useRef<number | undefined>(undefined);
  const panelRef = useRef<HTMLElement>(null);
  const keyGeo = useKeyPlan();
  const [panelH, setPanelH] = useState(0);
  const panelHRef = useRef(0);
  panelHRef.current = panelH;
  const [panelW, setPanelW] = useState(0);
  const [place, setPlace] = useState<string | null>(null);
  const [placeCat, setPlaceCat] = useState("all");
  const [locView, setLocView] = useState<"map" | "aerial">("map");
  const locViewRef = useRef(locView);
  locViewRef.current = locView;
  const [aerial, setAerial] = useState<AerialData | null>(null);
  const [live, setLive] = useState<{ src: string; rect: Rect; shot: string } | null>(null);
  const [readyCam, setReadyCam] = useState<string | null>(null);
  const stillRect = useRef<(Rect & { vw: number; vh: number }) | null>(null);
  const [vis, setVis] = useState<Record<string, Record<string, number>> | null>(null);
  useEffect(() => { loadVisibility().then(setVis).catch(() => {}); }, []);
  const mainRef = useRef<HTMLElement>(null);
  const livePlayed = useRef<string | null>(null);
  const busy = useRef(false);
  const leaveRef = useRef<() => void>(() => {});

  // URL <-> store (history entries per selection step; Back steps back)
  useEffect(() => { hydrateSelectionFromUrl(); return syncSelectionToUrl(); }, []);

  const onReady = useCallback((cam: string) => { setReadyCam(cam); beginOpening(); }, [beginOpening]);

  const notify = useCallback((msg: string | null) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    if (msg) toastTimer.current = window.setTimeout(() => setToast(null), 5000);
  }, []);

  // Normalise URL-supplied selections against the register once data is in
  const idx = data?.idx ?? null;
  useEffect(() => {
    if (!idx) return;
    const n = normaliseSelection(useSelectionStore.getState(), idx);
    const cur = useSelectionStore.getState();
    if (n.selection.tower !== cur.tower || n.selection.floor !== cur.floor || n.selection.unit !== cur.unit || n.selection.view !== cur.view || n.selection.room !== cur.room) replaceSelection(n.selection);
    if (n.dropped) notify(n.dropped);
  }, [idx, set, notify, sel.tower, sel.floor, sel.unit, sel.view]);
  // AUD-14: a camera id that is not in the data is dropped from the URL (the default view is shown, as before).
  useEffect(() => { if (data && sel.shot && !data.shots.some((x) => x.id === sel.shot)) replaceSelection({ shot: null }); }, [data, sel.shot]);

  // Load the camera sidecar + ID mask for the current shot (both before swapping the still)
  useEffect(() => {
    if (!data || !shot) return;
    let live = true;
    loadSidecar(shot).then(async (sc) => {
      const m = await maskFor(sc, data);
      if (live) setShown({ sidecar: sc, mask: m });
    }).catch(() => live && notify("This view could not be loaded."));
    return () => { live = false; };
  }, [data, shot, notify]);

  // ---------------------------------------------------------------- four-view rotation
  const stops = useMemo(() => (data && vp ? orbitStops(data.shots, vp.orientation) : []), [data, vp]);
  const curStop = shotObj && shotObj.stop !== undefined && stops.some((s) => s.id === shotObj.id) ? shotObj : undefined;
  const reduceMotion = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Preload both neighbours (clip, camera, pick mask) so a turn starts at once.
  usePreloadNeighbours(data, curStop, stops, reduceMotion);
  const goShot = useCallback((s: Shot) => replaceSelection({ shot: s.role === "hero" ? null : s.id }), []);
  const phone = vp?.phone ?? false;
  const mode: ViewMode = sel.view === "location" ? "location" : "hero";
  const setView = useCallback((v: ViewMode) => set({ view: v === "hero" ? null : v }), [set]);
  const shotRef = useRef(shotObj);
  shotRef.current = shotObj;
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  // Owner decision (2026-12-05, exterior selection): choosing a tower or a home never moves the camera, zooms or reframes. All three towers stay in the
  // normal composition; the selection is shown by the outline, the tint and the soft dim of the other towers. The earlier lens push (selectionFocus in
  // lib/hero/idMask.ts) is kept for the optional, user-started "Look closer" loupe only; nothing calls it on a selection.
  const focusNow = useCallback((_m: IdMask, _base: Crop, _target: Shot | undefined) => null as ReturnType<typeof selectionFocus> | null, []);
  /** Where a view's still will sit on screen once landed (same crop and push as RegisteredStill), for the end of a move. */
  const rectFor = useCallback((sc: HeroSidecar, m: IdMask, target: Shot, vw: number, vh: number): Rect => {
    const [W, H] = sc.size;
    const base = focusCrop(W, H, vw, vh, m.bbox, 0, 0, phone && target.role === "secondary" ? panelHRef.current : 0);
    return cropRect(W, H, zoomCrop(base, focusNow(m, base, target)));
  }, [phone, focusNow]);

  // ---- Camera moves: the runner (lib/hero/moveEngine.ts) owns the clip layers, the plan and the move input's effects on them.
  const tod = useTimeOfDay({ shotRef, modeRef, reduceMotion, busy });
  const eng = useMoveEngine({ data, vp, stops, reduceMotion, mode, tower: sel.tower, floor: sel.floor, phone, panelH, shotRef, modeRef, shownRef,
    stillRect, busy, livePlayed, tod, leaveRef, setView, setHover, setReadyCam, goShot, rectFor });
  const { moves, moving, mapReady, act } = eng;
  // P7-C3 (p7nav): a move that has ended leaves the camera at rest; the Back ladder records it (store.ts noteRestShot).
  useEffect(() => { if (!moving) noteRestShot(); }, [moving]);

  usePreloadSettled(data, shotObj, curStop, stops, reduceMotion, moving, readyCam);
  // Images <-> Location hand-over (the map, the pull-up and the way back).
  const { goLocation, leaveNow, onMapLeft, setMode } = useLocationHandover({ eng, mode, data, shotObj, stops, reduceMotion, mainRef, locViewRef, modeRef,
    shotRef, setLocView, setView, goShot, rectFor });
  leaveRef.current = leaveNow;
  // Arrows, the swipe and the gallery chips: every press moves the camera through the engine.
  const { rotate, goView } = useMoveInput({ eng, data, vp, stops, curStop, shotRef, dialog, selView: sel.view, arrival, opening });

  // Live gallery views (e.g. SG Highway with moving traffic): the clip plays once when the view opens and dissolves into the still,
  // which is its last frame. Reduced motion: the still only.
  const playLive = useCallback(() => {
    const s = shotObj, r = stillRect.current;
    if (!s?.live || !r || reduceMotion) return;
    loadClip(`/${s.live}`).then((src) => setLive({ src, rect: { left: r.left, top: r.top, width: r.width, height: r.height }, shot: s.id })).catch(() => {});
  }, [shotObj, reduceMotion]);
  const liveShot = shotObj?.live ? shotObj.id : null;
  // Arriving by a camera move, the live clip continues from the move's last frame (onLanded: the traffic where it was placed);
  // arriving any other way (link, crossfade), it starts once the still is up, blending in from the still.
  useEffect(() => { if (!liveShot) livePlayed.current = null; }, [liveShot]);
  useEffect(() => {
    if (!liveShot || moves.length || livePlayed.current === liveShot || readyCam !== liveShot || shown?.sidecar.camera !== liveShot) return;
    livePlayed.current = liveShot; playLive();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveShot, moves.length, readyCam === liveShot && shown?.sidecar.camera === liveShot]);
  useEffect(() => { if (live && live.shot !== shot) setLive(null); }, [live, shot]);

  // Phone sheet: peek on the overview, full once a tower is chosen.
  const tower = sel.tower;
  const floor = sel.floor;
  useEffect(() => { setSheet(tower && sel.view !== "location" ? "full" : "peek"); }, [tower, sel.unit, sel.view]);
  useEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => { setPanelH(el.offsetHeight); setPanelW(el.offsetWidth); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [idx]);

  const mask = shown?.mask ?? null;
  const { unit, floorUnits, hoverFloorUnits, towerX, lockNote, selectTower, selectFloor, selectHome } = useSelection({ idx, sel, set, hoverFloor, mask });
  // Continuity of place (ux/03): the home last opened stays marked on its floor list (session state, not the URL), and focus follows the
  // step the buyer took, so keyboard and screen-reader users are not dropped on <body> when the list they were in is replaced.
  const [recentUnit, setRecentUnit] = useState<string | null>(null);
  useEffect(() => { if (unit) setRecentUnit(unit.id); }, [unit]);
  const stepKey = `${mode}|${tower ?? ""}|${floor ?? ""}|${unit?.id ?? ""}`;
  const lastStep = useRef<string | null>(null);
  // Only a step the buyer took inside the panel moves focus (a pointer or key press there, within 1.5 s); URL loads, redirects and
  // normalisation never do.
  const userStepAt = useRef(-Infinity);   // never a recent step at load: a deep link must not move focus (it did for the first 1.5 s)
  const markUserStep = () => { userStepAt.current = performance.now(); };
  useEffect(() => {
    const fromUser = performance.now() - userStepAt.current < 1500;
    userStepAt.current = -Infinity;
    if (lastStep.current === null) { lastStep.current = stepKey; return; }      // first render (URL load, hydration): never move focus
    if (lastStep.current === stepKey) return;
    lastStep.current = stepKey;
    if (!fromUser) return;
    const active = document.activeElement;
    if (active && active !== document.body) return;                              // focus is still on something on the page: leave it
    const panel = panelRef.current;
    if (!panel) return;
    const target = (!unit && tower && floor !== null ? panel.querySelector<HTMLElement>(".home-btn.is-recent") : null) ?? panel.querySelector<HTMLElement>("h1.title");
    target?.focus({ preventScroll: true });
  }, [stepKey, unit, tower, floor]);

  // The descent clip is the hero camera's own frames: it sits exactly on the still (fixed for the length of the arrival).
  const [arriveRect, setArriveRect] = useState<Rect | null>(null);
  useEffect(() => {
    if (opening !== "run" || arrival !== "full" || arriveRect) return;
    const r = stillRect.current;
    if (r) setArriveRect({ left: r.left, top: r.top, width: r.width, height: r.height }); else arrive.onClipFail();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opening, arrival]);

  const loc = useLocationData(mode === "location" || moves.some((x) => x.target === LOCATION));
  useEffect(() => {
    if (mode !== "location" || aerial) return;
    fetch("/data/aerial.json").then((r) => (r.ok ? r.json() : null)).then((d) => d && setAerial(d)).catch(() => {});
  }, [mode, aerial]);

  // ---------------------------------------------------------------- the level datum and the leader (drawing set, N1)
  const datumGeom = useMemo(() => {
    if (!mask || !idx || !tower) return null;
    const levels = idx.floorsOf(tower).map((f) => f.level);
    return datumFor(mask, tower, levels, (h) => idx.unitById.get(h)?.levels);
  }, [mask, idx, tower]);
  const datum: DatumSpec | null = useMemo(() => {
    if (!datumGeom || !idx || !tower || mode !== "hero") return null;
    const marks = new Map<number, "duplex" | "villa">();
    for (const f of idx.floorsOf(tower)) if (f.levelType === "SKYVILLA") marks.set(f.level, "villa"); else if (f.levelType.startsWith("DUPLEX")) marks.set(f.level, "duplex");
    return {
      geom: datumGeom, tower, current: floor, marks, numbers: !phone,
      // Fix phase (BUG-07/E): only homes a buyer can actually choose are counted; a floor with none says so instead of "4 homes".
      homesOn: (l: number) => (idx.floor(tower, l)?.unitIds ?? []).filter((id) => { const u = idx.unitById.get(id); return u && isSelectable(u); }).length,
      onPick: (l: number) => { setHoverFloor(null); if (l !== useSelectionStore.getState().floor) set({ floor: l, unit: null }); },
      onPreview: setHoverFloor,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datumGeom, idx, tower, floor, phone, mode]);
  const leader: LeaderSpec | null = useMemo(() => {
    if (!mask || !sel.unit || phone || mode !== "hero") return null;
    const id = sel.unit;
    const box = slotBox(mask, `home:${id}`, (s) => mask.homeOf(s) === id);
    return box ? { box, to: () => panelRef.current?.getBoundingClientRect() ?? null } : null;
  }, [mask, sel.unit, phone, mode]);

  // ---------------------------------------------------------------- styling of the still
  const hoverHome = hover?.t.home ?? null;
  const hoverTower = hover?.t.tower ?? null;
  // Sprint 1 (C): while Find a home has a filter on, the homes that match light up on the building (the soft brass band the chosen floor uses) and the rest dim a little
  const fin = useFinderState();
  const hl = !tower ? activeFinderFilters(fin) : null;
  const hlKey = hl ? filtersKey(hl) : "";
  const styleKey = [shown?.sidecar.camera, tower, floor, sel.unit, tower || hl ? hoverHome : hoverTower, hoverFloor, mask ? 1 : 0, shotObj?.role, hlKey].join("|");
  const staticView = shotObj?.role === "secondary";
  // Sprint 1 (D): Tower A, B and C named above the towers on every side, in one fixed place; with a filter on they say how many homes match
  const towerLabels: TowerLabel[] | null = useMemo(() => {
    if (!mask || mode !== "hero" || staticView) return null;
    const counts = hl && idx ? matchCounts(idx.units, hl) : null;
    const out: TowerLabel[] = [];
    for (const t of ["A", "B", "C"] as TowerId[]) {
      const box = slotBox(mask, `tower:${t}`, (sl) => mask.towerOf(sl) === t);
      if (box) out.push({ id: t, box, text: `Tower ${t}`, sub: counts ? `${counts[t]} ${counts[t] === 1 ? "home" : "homes"}` : null, active: !tower || tower === t });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mask, mode, staticView, tower, hlKey, idx]);
  const styleOf = useCallback((slot: number): SlotStyle => {
    if (!mask || slot === 0 || staticView) return "none";
    const home = mask.homeOf(slot);
    const t = mask.towerOf(slot);
    if (!tower && hl) {
      if (!home) return "none";
      const hu = idx?.unitById.get(home);
      if (!hu || !isSelectable(hu)) return "none";          // a home being confirmed is never tinted, as everywhere else
      if (!matches(hu, hl)) return "softDim";
      return home === hoverHome ? "hover" : "floor";
    }
    if (!tower) return t && t === hoverTower ? "hoverTower" : "none";
    if (t !== tower) return "dim";
    if (!home) return "none";
    if (home === sel.unit) return "selected";
    const u = idx?.unitById.get(home);
    // Fix phase (BUG-07, D2): a home that cannot be selected gets no tint and no hover affordance at all. The picture never paints
    // data it cannot verify; the unavailable state stays in the floor grid and the finder.
    if (u && !isSelectable(u)) return "none";
    if (home === hoverHome) return "hover";
    if (floorUnits.has(home) || hoverFloorUnits.has(home)) return "floor";
    return "none";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [styleKey]);
  const outlineOf = useCallback((slot: number): number => {
    if (!mask || slot === 0 || staticView) return 0;
    const home = mask.homeOf(slot), t = mask.towerOf(slot);
    if (!tower && hl) {
      const hu = home ? idx?.unitById.get(home) : undefined;
      if (!hu || !isSelectable(hu) || !matches(hu, hl)) return 0;
      return home === hoverHome ? 1 : 3;
    }
    if (!tower) return t && t === hoverTower ? 1 : 0;
    if (home && home === sel.unit) return 2;
    const hu = home ? idx?.unitById.get(home) : undefined;
    if (home && home === hoverHome && t === tower && !(hu && !isSelectable(hu))) return 1;
    // group 3: the other homes of the chosen / hovered floor, a fill drawn as a traced shape like the rest (no outline), not as raw mask pixels
    if (home && t === tower && !(hu && !isSelectable(hu)) && (floorUnits.has(home) || hoverFloorUnits.has(home))) return 3;
    // a tower chosen and nothing narrower: its whole silhouette gets the paper rim (the other towers are dimmed), so the choice reads at a glance without moving the camera
    if (t === tower && !sel.unit && floorUnits.size === 0 && hoverFloorUnits.size === 0) return 5;   // its own group (drawn under the hover outline): sharing group 1 merged the hovered home into the silhouette and its outline vanished
    return 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [styleKey]);

  // ---------------------------------------------------------------- N3 floor plan and N7 story (useOverlayIntents.ts)
  const { planGo, setPlanGo, planEnter, setPlanEnter, closeSc, openPlan, closePlan, openStory, closeStory, closeStoryRef, storySimplex, storyDuplex, storyOrigin } =
    useOverlayIntents({ eng, data, vp, shotObj, shot, stillRect, readyCam, shown, set, mode, selView: sel.view, selUnit: sel.unit, unit, floor,
      reduceMotion, shotRef, modeRef, stops, goView });
  // W6 presenter: started from the Views menu, or by ?presenter=loop (a sales-office screen: it starts once the opening is done and starts over when it ends)
  const [presenting, setPresenting] = useState(false);
  const loopFlag = useRef(typeof window !== "undefined" && new URLSearchParams(window.location.search).get("presenter") === "loop");
  useEffect(() => { if (loopFlag.current && opening === "done") setPresenting(true); }, [opening]);
  // S5: the story is told for one tower: ?ptower=A|B|C on a sales screen in that tower, else the tower the visitor has open, else B
  const presenterScript = useMemo(() => {
    const q = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("ptower") : null;
    const t = ((PRESENTER_TOWERS as readonly string[]).includes(q ?? "") ? q : (PRESENTER_TOWERS as readonly string[]).includes(tower ?? "") ? tower : "B") as PresenterTower;
    return buildPresenterScript(t, idx?.unitById.get(presenterHome(t))?.corners ?? []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presenting, idx]);
  // a sales-loop screen (?presenter=loop) stays a sales-loop screen when a visitor takes the controls: after 120 s of quiet it returns to the start (KioskIdle). The loop address is kept, so a reload comes back to the loop.
  const stopPresenting = () => setPresenting(false);
  const kioskReturn = () => { setFinder(false); clearCompare(); if (mode === "location") setMode("hero"); setPresenting(true); };
  const back = useBackNavigation({ dialog, set, closePlan, closeStoryRef, closeLocation: () => setMode("hero") });
  // Find a home / Towers (design system nav). Both leave any open stage first, so the pane or the overview is always what the buyer sees.
  // The pane is not a place (no URL state): Escape, a selection, or Towers close it; browser Back leaves to the previous place.
  const finderOpening = useRef(false);   // opening the pane may itself change the mode or the view: that must not close it again
  const openFinder = () => {
    finderOpening.current = mode === "location" || !!sel.view;
    if (mode === "location") setMode("hero");
    if (sel.view) set({ view: null, room: null });
    setFinder(true);
  };
  const goTowers = () => {
    setFinder(false);
    if (mode === "location") setMode("hero");
    selectTower(null);   // also clears the lock note of an earlier home
    set({ view: null, room: null, tower: null, floor: null, unit: null });
  };
  // Any selection made elsewhere (the building, the floor ruler, Back) closes the pane; so does leaving the images.
  useEffect(() => { if (finderOpening.current) { finderOpening.current = false; return; } setFinder(false); }, [tower, floor, sel.unit, sel.view, mode]);
  // The explore panel must not cover the towers: on a desktop it is narrowed to the free margin beside the nearest tower, on whichever side it sits
  // (the picture itself never moves). The still settles after the view is ready, so the measure repeats for a moment and on resize.
  useEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const fit = () => {
      const m = shown?.mask, sc = shown?.sidecar, r = stillRect.current;
      if (phone || !m || !sc || !r) { el.style.removeProperty("--panel-w"); return; }
      const side = el.closest<HTMLElement>(".app")?.dataset.side === "right" ? "right" : "left";
      const x0 = r.left + (m.bbox.x0 * r.width) / sc.size[0], x1 = r.left + (m.bbox.x1 * r.width) / sc.size[0];
      const room = side === "left" ? x0 : window.innerWidth - x1;
      el.style.setProperty("--panel-w", `${Math.round(Math.max(244, Math.min(348, room - 28 - 14)))}px`);
    };
    fit();
    const t = [setTimeout(fit, 150), setTimeout(fit, 700), setTimeout(fit, 1600)];
    window.addEventListener("resize", fit);
    return () => { t.forEach(clearTimeout); window.removeEventListener("resize", fit); };
  }, [shown, readyCam, vp, phone, mode, idx, tower, floor]);   // eslint-disable-line react-hooks/exhaustive-deps
  // --- P7-E1 --- the push target: the home's window in the still's own mask, from the still's base framing (same fixed camera, longer lens)
  const bridgeGeometry = useCallback((u: UnitInfo): BridgeGeometry | null => {
    const m = shown?.mask, sc = shown?.sidecar, r = stillRect.current;
    if (!m || !sc || !r) return null;
    const [W, H] = sc.size;
    const base = focusCrop(W, H, r.vw, r.vh, m.bbox, 0, 0, 0);
    const box = slotBox(m, `h:${u.id}`, (sl) => m.homeOf(sl) === u.id);
    if (!box) return null;
    return { src: `/${sc.image.hero}`, from: { left: r.left, top: r.top, width: r.width, height: r.height },
      to: cropRect(W, H, zoomCrop(base, { box, k: windowPushK(base, box) })) };
  }, [shown]);
  const bridge = useWalkBridge({ enabled: walkEnabled(search), view: sel.view, unit: unit ?? null, reduced: reduceMotion, geometry: bridgeGeometry });

  const onPick = (t: StillTarget | null) => {
    if (!idx) return;
    if (!t) { if (sel.unit) set({ unit: null }); return; }
    // a lit home on the building opens straight away (Find a home is filtering): the buyer continues through the usual journey from there
    if (hl && t.home) { const hu = idx.unitById.get(t.home); if (hu && isSelectable(hu) && matches(hu, hl)) { setFinder(false); selectHome(hu); return; } }
    if (!tower || (t.tower && t.tower !== tower)) { selectTower((t.tower as TowerId) ?? null); return; }
    const u = t.home ? idx.unitById.get(t.home) : undefined;
    if (u) selectHome(u);
  };

  if (error) return (
    <main className="app" role="alert">
      <p className="fatal">The project data could not be loaded. Check your connection, then try again.</p>
      <p><button type="button" className="btn" onClick={() => window.location.reload()}>Try again</button></p>
    </main>
  );
  const tooltip = hover && idx ? tooltipText(hover.t, idx, tower) : null;
  const secondary = shotObj?.role === "secondary";
  // One chip per view: the hero ("Four sides") and the gallery views of this screen orientation (a view without a pair shows everywhere).
  // Every camera of this screen's orientation, for the key plan (the turnable four and the gallery views).
  const kpViews = data && vp ? data.shots.filter((s) => s.orientation === vp.orientation && (s.role === "hero" || s.role === "orbit" || s.role === "secondary")) : [];
  const chips = data && vp ? data.shots.filter((s) => (s.role === "secondary" || s.role === "hero") && (s.orientation === vp.orientation || (s.role === "secondary" && !s.pair))) : [];
  // A chosen home that this side of the towers does not show: point to the view that shows it best.
  const unseen = curStop && unit && vis && (vis[curStop.id]?.[unit.id] ?? 0) < VISIBLE_PX ? unit : null;
  const bestStop = unseen ? stops.reduce<Shot | undefined>((b, s) => ((vis?.[s.id]?.[unseen.id] ?? 0) > (b ? vis?.[b.id]?.[unseen.id] ?? 0 : VISIBLE_PX - 1) ? s : b), undefined) : undefined;
  const announce = mode === "location" ? "Location map." : idx ? announcement(idx, tower, floor, unit) : "";
  // A view over the images for the chosen home (plan now; tour and outlook in N4-N5).
  const overlay = mode === "hero" && unit && sel.view === "plan" ? "plan"
    : mode === "hero" && unit && sel.view === "tour" && tourFor(unit) ? "tour"
    : mode === "hero" && tower && floor !== null && sel.view === "outlook" ? "outlook"
    : mode === "hero" && sel.view === "story" ? "story" : null;
  // Owner decision 2026-12-08: desktop opens live 3D by default, phones the panorama (lib/live3d/support.ts). "Walk in 3D (prototype)" on the panorama
  // sets ?walk=live for this visit only; it is dropped again when the walkthrough closes, so the next walkthrough opens with the device's default.
  const enterLive = useCallback(() => {
    const q = new URLSearchParams(window.location.search); q.set("walk", "live");
    window.history.replaceState(window.history.state, "", `${window.location.pathname}?${q.toString()}${window.location.hash}`);
    setSearch(window.location.search);
  }, []);
  // The buyer chose the photo walkthrough from the slow-device message: the address says so (?walk=pano), replacing the entry (no new history entry), and it is
  // dropped again when the walkthrough closes, like ?walk=live. Browser Back and Forward re-read the address, so the engine shown is always the one the address names.
  const pickedPano = useRef(false);
  const usePhoto = useCallback(() => {
    const q = new URLSearchParams(window.location.search); q.set("walk", "pano"); pickedPano.current = true;
    window.history.replaceState(window.history.state, "", `${window.location.pathname}?${q.toString()}${window.location.hash}`);
    setSearch(window.location.search);
  }, []);
  useEffect(() => { const f = () => setSearch(window.location.search); window.addEventListener("popstate", f); return () => window.removeEventListener("popstate", f); }, []);
  const wasTour = useRef(false);
  useEffect(() => {
    const was = wasTour.current; wasTour.current = overlay === "tour";
    if (!was || overlay === "tour") return;
    // leaving the walkthrough: its buttons are gone, so the keyboard goes back to the way in (or the home card), never to nothing
    requestAnimationFrame(() => { const a = document.activeElement; if (!a || a === document.body) (document.querySelector<HTMLElement>(".walk-cta-btn") ?? panelRef.current)?.focus({ preventScroll: true }); });
    const mine = (w: string | null) => w === "live" || (w === "pano" && pickedPano.current);   // ?walk=pano from a link stays; the one the slow-device message wrote goes
    setSearch((cur) => { const q = new URLSearchParams(cur); if (!mine(q.get("walk"))) return cur; q.delete("walk"); const qs = q.toString(); return qs ? `?${qs}` : ""; });
    const u = new URLSearchParams(window.location.search);
    if (mine(u.get("walk"))) { u.delete("walk"); pickedPano.current = false; const qs = u.toString(); window.history.replaceState(window.history.state, "", `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`); }
  }, [overlay]);
  // Desktop: the card sits bottom-left, and moves to the right when the chosen tower is on the left of the image.
  const side = !phone && mode === "hero" && tower && (towerX.get(tower) ?? 0.5) < 0.42 ? "right" : undefined;

  // --- debug:transitions start (WP-01): read-only exterior state sampler; only with ?debug=transitions; no effect otherwise ---
  useEffect(() => {
    if (!DEBUG_TRANSITIONS) return;
    const samples: Record<string, unknown>[] = [];
    const SAMPLE_RING = 20000;
    let raf = 0, frames = 0, costSum = 0, costMax = 0, flyingSince = -1, flyingDone = false;
    let prevCount = -1, prevBusy = false, prevBraking = false;
    const onInput = (e: Event) => {
      const el = e.target as HTMLElement | null;
      const hit = el?.closest?.(".orbit-btn, .chip, button, a, [role=button], .marker") ?? null;
      dbgEvent("input", { ev: e.type, key: (e as KeyboardEvent).key ?? null, what: hit ? (hit.getAttribute("aria-label") ?? hit.textContent ?? "").trim().slice(0, 60) : null, busy: busy.current });
    };
    const frame = () => {
      const c0 = performance.now();
      const mv = eng.movesRef.current;
      const turnEls = document.querySelectorAll<HTMLElement>(".turn");
      const main = document.querySelector("main.app");
      const still = document.querySelector<HTMLElement>('[data-testid="still"]');
      const layers = mv.map((m, i) => {
        const el = turnEls[i];
        const v = el?.querySelector("video") ?? null;
        return { id: m.id, target: m.target, origin: m.origin, clip: m.url.split("/").pop() ?? "", armed: !!m.armed, hold: !!m.hold, live: !!m.live,
          drive: !!m.drive, rate: m.rate ?? 1, state: el?.dataset.state ?? null, ct: v ? +v.currentTime.toFixed(3) : null,
          dur: v && v.duration > 0 ? +v.duration.toFixed(3) : null, pr: v ? +v.playbackRate.toFixed(3) : null, paused: v ? v.paused : null,
          ended: v ? v.ended : null, rs: v ? v.readyState : null, drv: el?.dataset.drive ?? null };
      });
      const p = eng.pending.current;
      const fl = eng.flying.current;
      if (fl && flyingSince < 0) { flyingSince = c0; flyingDone = false; }
      if (!fl) { flyingSince = -1; }
      if (fl && flyingSince >= 0 && !flyingDone && c0 - flyingSince > CLIP_WAIT_MS) { flyingDone = true; dbgEvent("flying-over-wait", { to: fl.to }); }
      if (mv.length !== prevCount) { dbgEvent("layers", { n: mv.length, ids: mv.map((m) => m.id) }); prevCount = mv.length; }
      if (busy.current !== prevBusy) { dbgEvent("busy", { v: busy.current }); prevBusy = busy.current; }
      if (eng.braking.current !== prevBraking) { dbgEvent("braking", { v: eng.braking.current }); prevBraking = eng.braking.current; }
      samples.push({ t: +c0.toFixed(2), mode: modeRef.current, shot: shotRef.current?.id ?? null, still: still?.dataset.shot ?? null,
        moving: main?.getAttribute("data-moving") ?? null, busy: busy.current, pending: p ? `${p.kind}${"id" in p ? `:${p.id}` : ""}` : null,
        plan: eng.plan.current.map((s) => s.to), flying: fl?.to ?? null, braking: eng.braking.current, ctl: eng.ctl.current?.progress() ?? null, layers });
      if (samples.length > SAMPLE_RING) samples.splice(0, samples.length - SAMPLE_RING);
      const cost = performance.now() - c0;
      frames++; costSum += cost; costMax = Math.max(costMax, cost);
      raf = requestAnimationFrame(frame);
    };
    window.addEventListener("pointerdown", onInput, true);
    window.addEventListener("keydown", onInput, true);
    raf = requestAnimationFrame(frame);
    const w = window as unknown as { __amayaCam?: unknown };
    w.__amayaCam = {
      state: () => samples[samples.length - 1] ?? null,
      events: (n?: number) => dbgEvents(n),
      dump: () => ({ samples: samples.slice(), events: dbgEvents(), sampler: { frames, meanMs: frames ? +(costSum / frames).toFixed(4) : 0, maxMs: +costMax.toFixed(3) }, drive: DRIVE_MODE }),
      clear: () => { samples.length = 0; dbgClear(); frames = 0; costSum = 0; costMax = 0; },
    };
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointerdown", onInput, true);
      window.removeEventListener("keydown", onInput, true);
      if (w.__amayaCam) w.__amayaCam = undefined;
    };
  }, []);
  // --- debug:transitions end (WP-01) ---

  // The context bar's crumbs (ux/02 §1.1): AMAYA › Tower › Floor › home › stage. Each is a button to its level; the last is current.
  const STAGE: Record<string, string> = { plan: "Plan", tour: "Walkthrough", outlook: "View from this home", story: "Project story" };
  const go = (p: Partial<Selection>) => set({ view: null, room: null, ...p });
  const crumbs: Crumb[] = (() => {
    const items: Crumb[] = [{ label: "AMAYA", onGo: () => (mode === "location" ? setMode("hero") : go({ tower: null, floor: null, unit: null })) }];
    if (mode === "location") items.push({ label: "Location" });
    else {
      if (tower) items.push({ label: `Tower ${tower}`, onGo: () => go({ tower, floor: null, unit: null }) });
      if (tower && floor !== null) items.push({ label: `Floor ${floor}`, onGo: () => go({ tower, floor, unit: null }) });
      if (unit) items.push({ label: unit.id, onGo: () => go({ tower, floor, unit: unit.id }) });
      if (overlay) items.push({ label: STAGE[overlay] ?? overlay });
    }
    const last = items[items.length - 1]!;
    items[items.length - 1] = { label: last.label, current: true };
    return items;
  })();

  // Redesign: the default view is the architecture only. The tower list is a deliberate request (the Towers link), never an automatic panel.
  const [towersOpen, setTowersOpen] = useState(false);
  const atOverview = mode !== "location" && !finder && !tower && !sel.unit && !overlay;
  const onTowers = () => {
    if (atOverview) { setTowersOpen((o) => !o); return; }
    // AUD-11: from a chosen tower the list opens in the same click (it used to take a second one); from the plan, story or location it stays closed.
    const fromTower = !!tower && !overlay && !finder && mode === "hero";
    goTowers(); setTowersOpen(fromTower);
  };
  useEffect(() => { if (tower || finder || mode === "location" || overlay) setTowersOpen(false); }, [tower, finder, mode, overlay]);
  const quiet = !phone && atOverview && !towersOpen;
  // The 3D walkthrough action (fix phase, AUD-06): it opens the walkthrough of the home the buyer chose, and never chooses a home or a floor
  // itself. With only a tower or a floor chosen it stays visible but asks for a home (the floor panel is where the choice is made).
  const walkHome = idx && !phone && unit && tourFor(unit) ? unit : null;
  const walkNeedsHome = !!idx && !phone && !!tower && !unit;
  const stillLight = shown && !tod.todDim && sel.light && shotObj?.id === shown.sidecar.camera && shotObj.tod?.includes(sel.light) ? sel.light : null;
  const homeLk = unit ? homeLook(unit.corners) : null, homeFacing = homeLk ? { bearing: homeLk.bearing, label: `Living-room side faces about ${homeLk.word}` } : null;   // a plain value (an early return above forbids a hook here); the map re-draws only when the bearing or label changes
  return (
    <ExperienceShell mainRef={mainRef}
      attrs={{ "data-planrise": planGo && planGo.stage !== "rise" ? planGo.stage : undefined, "data-overlay": overlay ?? undefined, "data-opening": opening, "data-arrival": arrival,
        "data-clip-shown": arrive.clipShown ? "1" : undefined, "data-moving": moving ? "1" : undefined, "data-sheet": phone ? sheet : undefined, "data-side": side, "data-mode": mode }}
      stage={<ExperienceStage facing={homeFacing} phone={phone} panelW={panelW} panelH={panelH} mode={mode} secondary={secondary} loc={loc} place={place} placeCat={placeCat}
        setPlace={setPlace} locView={locView} setLocView={setLocView} aerial={aerial} eng={eng} mapReady={mapReady} onMapLeft={onMapLeft} readyCam={readyCam}
        setView={setView} shown={shown} styleKey={styleKey} styleOf={styleOf} outlineOf={outlineOf} setHover={setHover} onPick={onPick} onReady={onReady}
        stillRect={stillRect} focusNow={focusNow} shotObj={shotObj} shot={shot} tower={tower} floor={floor} onSwipe={curStop ? (d) => rotate(d) : undefined}
        datum={datum} leader={leader} towerLabels={towerLabels} labelKey={`${shown?.sidecar.camera}|${tower}|${hlKey}`} stillLight={stillLight} data={data} live={live} setLive={setLive} playLive={playLive} reduceMotion={reduceMotion}
        opening={opening} arrival={arrival} arrive={arrive} arriveRect={arriveRect} />}
      topBar={<>
      <TopBar onStory={openStory} mode={mode} onMode={setMode} chips={chips} curStop={!!curStop} shot={shot} onView={goView} onHome={onTowers}
        onPresent={() => { setFinder(false); setPresenting(true); }} onFind={openFinder} findOpen={finder} storyOpen={overlay === "story"} onEnquire={() => setDialog("enquire")}
        nightLit={sel.light === "night" && !!shotObj?.tod?.includes("night")}
        ctx={<ContextBar crumbs={crumbs} phone={phone} />} phone={phone}
        // The landing hero is itself a stop (stop 0), so it must not count as a stop away from the landing.
        onReplay={atLandingView({ mode, overlay, tower, unit, view: sel.view, curStop: !!curStop && curStop.role !== "hero", heroRole: shotObj?.role === "hero" }) ? arrive.replay : undefined}
        landingSet={vp ? arrivalSetFor(vp.orientation) : null} />
      </>}
      controls={<>
      {mode === "hero" && !phone && !overlay && !finder && (
        <>
          <ViewDock stops={stops} views={kpViews} cur={shotObj ?? undefined} moving={moving} onStop={(id) => act({ kind: "stop", id })} onGo={(sh) => (sh.stop !== undefined ? act({ kind: "stop", id: sh.id }) : goView(sh))} />
          <TimeScrubber presets={shotObj?.tod ?? []} light={sel.light} onLight={(l) => replaceSelection({ light: (l as Exclude<typeof sel.light, undefined>) ?? null })} />
          {walkHome && <WalkCta onClick={() => set({ view: "tour" })} />}
          {walkNeedsHome && <WalkCta needsHome note="Choose a home to step inside" onClick={() => { panelRef.current?.querySelector<HTMLElement>("button:not([disabled]):not([aria-disabled=true])")?.focus(); }} />}
        </>
      )}
      {mode === "hero" && (
        <ViewControls geo={keyGeo} views={kpViews} cur={shotObj ?? undefined} stops={stops} stop={curStop} tower={tower} phone={phone}
          bottom={phone ? panelH + 12 : undefined} unseen={unseen?.id ?? null} best={bestStop}
          onTurn={rotate} onStop={(id) => act({ kind: "stop", id })} onGo={(s) => (s.stop !== undefined ? act({ kind: "stop", id: s.id }) : goView(s))} />
      )}

      </>}
      panel={<>
      {idx && (
        <aside ref={panelRef} id="amaya-panel" tabIndex={-1} className="panel ui-layer" data-quiet={quiet ? "1" : undefined} aria-label="Explore AMAYA" onClickCapture={markUserStep} onKeyDownCapture={markUserStep}>
          {phone && (
            <button className="sheet-handle" onClick={() => setSheet(sheet === "full" ? "peek" : "full")} aria-expanded={sheet === "full"}
              aria-label={sheet === "full" ? "Show less" : "Show more"}><span aria-hidden="true" /></button>
          )}
          {mode === "location" && <LocationPanel data={loc} place={place} cat={placeCat} onPlace={(id) => { setPlace(id); if (id) setLocView("map"); }} onCat={(c) => { setPlaceCat(c); setPlace(null); }}
            view={aerial ? locView : null} onView={(v) => { setLocView(v); if (v === "aerial") setPlace(null); }} />}
          {mode !== "location" && finder && <HomeFinder idx={idx} onPick={(u) => { setFinder(false); selectHome(u); }} onClose={() => setFinder(false)} />}
          {mode !== "location" && !finder && !tower && <Overview idx={idx} onTower={selectTower} onHover={(t) => setHover(t ? { t: { slot: -1, tower: t }, x: -1, y: -1 } : null)} />}
          {mode !== "location" && !finder && tower && !unit && <TowerView key={tower} idx={idx} tower={tower} floor={floor} onFloor={selectFloor} onHoverFloor={setHoverFloor} onHome={selectHome} lockNote={lockNote} recent={recentUnit} />}
          {mode !== "location" && !finder && unit && <HomeView key={unit.id} idx={idx} u={unit} floor={floor} onFloor={(l) => set({ floor: l })} onBack={back} onEnquire={() => setDialog("enquire")} onPlan={openPlan} onOutlook={() => set({ view: "outlook" })} />}
          <footer className="legal">
            <span>{data?.credits.renderLabel ?? "Artist\u2019s impression."}{shotObj?.beauty === "interim" ? " Preview image." : ""}</span>
            <button className="link" onClick={() => setDialog("credits")}>Credits</button>
          </footer>
        </aside>
      )}
      {!phone && idx && (
        <p className={`legal-float ui-layer${quiet ? "" : " beside-panel"}`}>{data?.credits.renderLabel ?? "Artist\u2019s impression."} <button className="link" onClick={() => setDialog("credits")}>Credits</button></p>
      )}
      </>}
      overlays={<>
      {loopFlag.current && !presenting && opening === "done" && <KioskIdle onReturn={kioskReturn} />}
      {presenting && <Presenter loop={loopFlag.current} script={presenterScript} onStop={stopPresenting} />}
      <ExperienceOverlays planGo={planGo} setPlanGo={setPlanGo} closeSc={closeSc} planEnter={planEnter} setPlanEnter={setPlanEnter}
        storySimplex={storySimplex} storyDuplex={storyDuplex} storyOrigin={storyOrigin} closeStory={closeStory} unit={unit} idx={idx} data={data}
        phone={phone} floor={floor} tower={tower} overlay={overlay} search={search} sel={sel} vp={vp} set={set} back={back} setDialog={setDialog} onEnterLive={enterLive} onUsePhoto={usePhoto} onLocation={() => setMode("location")}
        bridging={bridge.intent ? !bridge.walkShown : undefined} onBridgeReady={bridge.setReady} />
      {bridge.intent && (
        <WalkBridge id={bridge.intent.id} src={bridge.intent.geo.src} from={bridge.intent.geo.from} to={bridge.intent.geo.to}
          reduced={bridge.intent.reduced} ready={bridge.ready} cancelled={bridge.intent.cancelled}
          label={bridge.intent.guided ? `Going to ${PILOT.fromName}\u2026` : "Going to the walkthrough\u2026"}
          badge={doorBadge(bridge.intent.unit)} onPhase={bridge.setPhase} onGone={bridge.gone} onCancel={back} />
      )}
      </>}
      status={<>
      <div className="sr-only" aria-live="polite" aria-atomic="true">{announce}</div>

      {tooltip && hover && hover.x >= 0 && <HoverTip x={hover.x} y={hover.y}>{tooltip}</HoverTip>}
      {toast && <div className="toast glass" role="status">{toast}</div>}
      </>}
      dialogs={<>
      {dialog === "credits" && data && (
        <Dialog label="Credits" onClose={() => setDialog(null)}>
          <h2>Credits</h2>
          <p>{data.credits.mapLine}</p>
          <p className="muted">{data.credits.ccByNote}</p>
          <ul className="credits">{data.credits.ccBy.map((c) => <li key={c}>{c}</li>)}</ul>
          {data.credits.cc0?.length ? <><p className="muted">{data.credits.cc0Note}</p><ul className="credits">{data.credits.cc0.map((c) => <li key={c}>{c}</li>)}</ul></> : null}
          <div className="actions">
            <button className="btn" onClick={() => setDialog(null)} data-autofocus>Close</button>
            <button className="btn btn-ghost" onClick={() => { forgetArrival(); window.location.assign("/"); }}>Replay the arrival</button>
          </div>
        </Dialog>
      )}
      {dialog === "enquire" && <Enquire u={unit} onClose={() => setDialog(null)} />}
      </>}
    />
  );
}
