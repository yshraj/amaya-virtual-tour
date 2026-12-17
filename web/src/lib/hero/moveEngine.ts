"use client";

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import type { Drive, Entry, Rect, TurnControl } from "@/lib/hero/types";
import type { SkyView } from "@/lib/location/types";
import { BRAKE_MS, easeSlope, journeyCruise, legsSeconds, lengthOf, secondsOf, turnBackIsShorter } from "@/lib/hero/planner";
import { LOCATION, loadClip, planTo, planToLocation, reverseClip, skyView, type Step } from "@/lib/hero/orbit";
import type { IdMask } from "@/lib/hero/idMask";
import { CLIP_WAIT_MS, rectOf, skyRect, timeout } from "@/lib/hero/moveGeometry";
import { loadMapModule } from "@/lib/location/warm";
import { loadSidecar, resolveShot, type AmayaData, type HeroSidecar, type Shot } from "@/lib/data/useAmaya";
import { maskFor, type useViewport } from "@/lib/hero/assets";
import { popGate, useSelectionStore, type TowerId, type ViewMode } from "@/lib/state/store";
import { setMoveStatus, setSkipHandler } from "@/lib/hero/moveStatus";
import { LOCATION_PLACE, placeName } from "@/lib/hero/placeName";
// --- debug:transitions start (WP-01): the drive override is read only with ?debug=transitions&drive=1; the shipped default stays false ---
import { DEBUG_DRIVE, dbgEvent } from "@/lib/debug/transitions";
// --- debug:transitions end (WP-01) ---

/**
 * One clip layer on screen. target: the shot it lands on, or LOCATION (the map takes over at the end); origin: where it started.
 * hold: keep the last frame (another move continues from it); live: a view's own clip (traffic), not a camera move.
 */
export interface Turn {
  id: number; src: string; url: string; from: Rect; to: Rect; target: string; origin: string; rate?: number; entry?: Entry; startAt?: number;
  hold?: boolean; live?: boolean; sc?: HeroSidecar; m?: IdMask;
  /** Speed control (planner.ts) of a move that is part of a journey or a reversal; L is the clip's perceptual length. */
  drive?: Drive; L?: number;
  /** Pre-mounted behind the move before it: shows when that move ends. */
  armed?: boolean;
  /** WP-T3 (Location return, Q3): a gallery view the buyer left from. The return lands on its side, then cross-fades to this view. */
  afterShot?: Shot;
}
/** What the buyer asked for: a side or gallery view, the map, or back to the images. */
export type Intent = { kind: "stop" | "view"; id: string } | { kind: "location" } | { kind: "images" };
/** Moves chained through several views run a little faster, and without a dissolve between them. */
const CHAIN_RATE = 1.25;
/** The highest playback rate a journey leg may ask for (Chrome accepts 1/16 to 16). */
const RATE_CAP = 16;
/** WP-T3 (G-2): the plan's rise to the top view plays at this rate, so the click-to-sheet move stays within 3.5 s. */
export const PLAN_RISE_RATE = 2.0;
/**
 * Journey drive (planner.ts rate control, the next leg pre-mounted, reversal by braking). false = the legacy serial chain (each leg
 * plays at CHAIN_RATE and is handed over at landing; reversal freezes at once). Kept off by default until the transition probe is clean
 * (docs/amaya-interior-v2/qa/C1_report.md). The planner (Dijkstra over seconds) is used either way.
 */
// --- debug:transitions start (WP-01): the drive override is read only with ?debug=transitions&drive=1; the shipped default stays false ---
// WP-X2 (decision, 2026-11-29): the planner drive is the default. Re-measured with 10 runs per engine (planner/AGGREGATE.md): the same
// gate verdicts on every row, and 26 % faster on E-03 and 30 % faster on E-05; legacy also failed the E-03 100 ms reverse edge in 3 of 10
// runs. `?debug=transitions&drive=0` selects the legacy chain for comparison.
// WP-Q2: default is the LEGACY clip-chain engine. The planner (drive) is 26-30% faster on E-03/E-05 (WP-X2, 10 runs) but, as the default, camera.spec.ts:83 (rapid clicks, phone CPU x6) shows a 54-80 px framing jump at landing in 3 of 4 runs, and E-03 missed its 100 ms edge by 0.1 ms once. Legacy passes all of them. Planner stays available with ?debug=transitions&drive=1.
export const DRIVE_MODE = DEBUG_DRIVE ?? false;
/** The pull-up fallback (WP-L-4, E-20): the still dissolves out in 0.4 s, then the map fades in over 0.32 s (the aerial dissolve time). */
const FALLBACK_DISSOLVE_MS = 400;
const LOCATION_FADE_MS = 320;
// --- debug:transitions end (WP-01) ---
type Vp = ReturnType<typeof useViewport>;
type Shown = { sidecar: HeroSidecar; mask: IdMask } | null;

export interface EngineArgs {
  data: AmayaData | null | undefined;
  vp: Vp;
  stops: Shot[];
  reduceMotion: boolean;
  mode: ViewMode;
  tower: TowerId | null;
  floor: number | null;
  phone: boolean;
  panelH: number;
  shotRef: MutableRefObject<Shot | undefined>;
  modeRef: MutableRefObject<ViewMode>;
  shownRef: MutableRefObject<Shown>;
  stillRect: MutableRefObject<(Rect & { vw: number; vh: number }) | null>;
  busy: MutableRefObject<boolean>;
  livePlayed: MutableRefObject<string | null>;
  tod: { dimThen: (it: Intent, run: MutableRefObject<(it: Intent) => void>) => boolean };
  /** Written each render by the caller: Location's leaveNow (the engine calls it, the Location hook owns it). */
  leaveRef: MutableRefObject<() => void>;
  setView: (v: ViewMode) => void;
  setHover: (v: null) => void;
  setReadyCam: (v: string | null) => void;
  goShot: (s: Shot) => void;
  rectFor: (sc: HeroSidecar, m: IdMask, target: Shot, vw: number, vh: number) => Rect;
}

export type MoveEngine = ReturnType<typeof useMoveEngine>;

/**
 * The camera-move runner (docs/phase4/v1/TRANSITIONS.md). A destination becomes a plan of steps, one clip each, run back to back on a stack
 * of clip layers: a clip holds its last frame until the next one is on screen, so nothing else shows between legs, and the still under
 * the clips changes only while a clip covers it. Input during a move is never dropped and never races: it becomes the new destination,
 * planned from where the camera lands or, when turning back is shorter, by reversing the move from the frame on screen. A missing or
 * slow clip falls back to a crossfade to where the camera was heading.
 */
export function useMoveEngine(a: EngineArgs) {
  const { data, vp, stops, reduceMotion, mode, tower, floor, phone, panelH, shotRef, modeRef, shownRef, stillRect, busy, livePlayed, tod, leaveRef, setView, setHover, setReadyCam, goShot, rectFor } = a;
  const [moves, setMoves] = useState<Turn[]>([]);
  const movesRef = useRef(moves);
  movesRef.current = moves;
  const moving = moves.some((x) => !x.live);
  const [handover, setHandover] = useState<SkyView | null>(null);
  const [leaving, setLeaving] = useState<SkyView | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const mapReadyRef = useRef(false);
  mapReadyRef.current = mapReady;
  /** The Location hand-back move, kept until the map has left (Location owns the logic; the engine clears it on a jump). */
  const returning = useRef<Omit<Turn, "id"> | null>(null);
  const plan = useRef<Step[]>([]);
  const pending = useRef<Intent | null>(null);
  /** The step whose clip is loading (started, not yet on screen). */
  const flying = useRef<Step | null>(null);
  const ctl = useRef<TurnControl | null>(null);
  const seq = useRef(0);
  /** Invalidates the moves that are still loading (a plan change or a failed move makes them stale). */
  const armToken = useRef(0);
  /** The move that has reached its last frame most recently (a move armed after that starts at once). */
  const endedLayer = useRef<number | null>(null);
  /** A reversal is braking to rest: further input waits for the reverse clip. */
  const braking = useRef(false);
  /** WP-T3: called by act() for every press that is not the overlay's own move (the overlay cancels its waiting plan or story). */
  const userIntent = useRef<(() => void) | null>(null);
  /** WP-T3: set by the overlay while it starts its own move, so that move does not cancel the overlay's intent. */
  const ownIntent = useRef(false);
  /** WP-T3: set by the overlay while it starts the plan's rise (played at PLAN_RISE_RATE). */
  const planRise = useRef(false);
  /** WP-T3 (J-19): a browser Back/Forward applied once the move it interrupted has landed (see popGate in store.ts). */
  const popApply = useRef<(() => void) | null>(null);
  const flushPop = () => { const f = popApply.current; if (f && !busy.current) { popApply.current = null; f(); } };
  const shotById = useCallback((id: string | null | undefined) => (id ? data?.shots.find((x) => x.id === id) : undefined), [data]);
  const push = useCallback((t: Omit<Turn, "id">) => { const id = ++seq.current; setMoves((ms) => [...ms, { ...t, id }]); return id; }, []);
  const setLayer = useCallback((id: number, p: Partial<Turn>) => setMoves((ms) => ms.map((x) => (x.id === id ? { ...x, ...p } : x))), []);
  /** The camera move on screen (not a view's own live clip, not one that waits armed). */
  const active = () => { const ms = movesRef.current; for (let i = ms.length - 1; i >= 0; i--) if (!ms[i]!.live && !ms[i]!.armed) return ms[i]!; return null; };
  const endLoad = useCallback((s: Shot) => (data ? loadSidecar(s.id).then(async (sc) => ({ sc, m: await maskFor(sc, data) })) : Promise.reject(new Error("no data"))), [data]);

  /** Steps from a view (or the map) to what an intent asks for; null when it cannot be planned from there. */
  const stepsFor = useCallback((it: Intent, fromId: string): Step[] | null => {
    if (fromId === LOCATION) return it.kind === "location" ? [] : null;
    const from = shotById(fromId);
    if (!from) return null;
    if (it.kind === "images") return [];
    if (it.kind === "location") return planToLocation(stops, from);
    const t = shotById(it.id);
    return t ? planTo(stops, from, t) : null;
  }, [stops, shotById]);
  /** The move that is armed (pre-mounted, waiting for the one before it to end), if any. */
  const armedLayer = (): Turn | null => movesRef.current.find((x) => x.armed) ?? null;
  /** Drop the armed move (input changed the plan: it is planned again from where the camera lands). */
  const dropArmed = useCallback(() => { armToken.current++; setMoves((ms) => ms.filter((x) => !x.armed)); }, []);
  /** The cruise speed of the journey in progress (one speed for all its legs, planner.ts journeyCruise). */
  const journeyV = useRef<number | null>(null);
  /** The speed the journey carries out of the leg last started: the next leg carries it in. */
  const carry = useRef<number | null>(null);
  const locFadeIn = useRef(false);                                    // set by the pull-up fallback: the map fades in on arrival
  /**
   * Input that extends a journey by `ahead` (the legs that follow the move on screen). The move passes its view and carries on, with no
   * rest: a move that is still eased (before its midpoint) takes on the journey's speed from its current speed, and the last leg of a
   * journey is no longer eased into rest.
   */
  const chainInto = (ahead: Step[]) => {
    if (!ahead.length) return;
    // WP-T3 (NEW-2): a press that extends the journey is a new destination too (rotate's same-direction path does not call act).
    if (!ownIntent.current) userIntent.current?.();
    const arm = armedLayer();
    const lay = arm ?? active();
    if (!DRIVE_MODE || !lay || lay.live) return;
    const u = arm ? 0 : ctl.current?.progress() ?? 1;
    if (lay.drive) {
      if (lay.drive.tail !== RATE_CAP && (arm || u < 0.5)) setLayer(lay.id, { drive: { ...lay.drive, tail: RATE_CAP } });
      return;
    }
    if (arm || u >= 0.5) return;
    const V = journeyCruise(lengthOf(lay.url) + ahead.reduce((sum, x) => sum + lengthOf(x.url), 0));
    const L = lengthOf(lay.url), D = secondsOf(lay.url);
    journeyV.current = V; carry.current = V;
    setLayer(lay.id, { drive: { L, a: L * easeSlope(u) / D, b: V, cap: RATE_CAP, tail: RATE_CAP, u0: u } });
  };
  /** Where the camera is heading: further input is planned from there. */
  const heading = (): string | null => {
    const p = pending.current;
    if (p) return p.kind === "location" ? LOCATION : p.kind === "images" ? active()?.origin ?? null : p.id;
    const arm = armedLayer();
    if (arm) return arm.target;
    if (plan.current.length) return plan.current[plan.current.length - 1]!.to;
    return flying.current?.to ?? active()?.target ?? shotRef.current?.id ?? null;
  };

  /** No clip (missing, slow, or reduced motion): crossfade straight to where the camera was heading. */
  const jumpTo = useCallback((dest: string | null) => {
    busy.current = false; plan.current = []; pending.current = null; returning.current = null; flying.current = null; armToken.current++;
    setMoves([]);
    if (dest === LOCATION) { setView("location"); return; }
    const s = shotById(dest);
    if (s && shotRef.current?.id !== s.id) goShot(s);
    if (modeRef.current !== "hero") setView("hero");
    flushPop();
  }, [shotById, goShot, setView]);

  /**
   * Speed control of one leg. The first leg of a journey starts from rest (its clip's own ease in); the others carry the journey's speed
   * straight through each view they pass; the last leg eases into rest (the clip's own ease out).
   */
  const legDrive = (url: string, prevOut: number | null, last: boolean): { drive: Drive; out: number } => {
    const L = lengthOf(url), V = journeyV.current ?? journeyCruise(L);
    return { drive: { L, a: prevOut ?? V, b: V, cap: prevOut === null ? 1 : RATE_CAP, tail: last ? 1 : RATE_CAP }, out: V };
  };

  /**
   * The pull-up cannot run (its clip is missing or too slow, or the still's sidecar or orbit set is not known): a logged fallback. The still
   * dissolves out, then the map fades in (in Location the still is unmounted, so the map carries the fade in). Not a cut (WP-L-4, WP-FIX1,
   * WP-T4 T4-02).
   */
  const locationFallback = (origin: string, reason: string) => {
    dbgEvent("fallback", { reason, target: LOCATION, origin });
    setMoveStatus({ phase: "fallback", destinationLabel: "Location" });
    const token = armToken.current;
    const still = document.querySelector<HTMLElement>('[data-testid="still"]');
    const out = still?.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: FALLBACK_DISSOLVE_MS, easing: "ease-out", fill: "forwards" });
    const go = () => {
      if (token !== armToken.current) return;                           // a newer move or a jump superseded this fallback
      locFadeIn.current = true;
      jumpTo(LOCATION);
      setMoveStatus({ phase: "idle", destinationLabel: null });
    };
    if (out) out.finished.then(go, go); else go();
  };

  const runStep = useCallback((step: Step, origin: string, chained: boolean) => {
    const r = stillRect.current;
    armToken.current++;                                               // a move started now supersedes any that waited to be armed
    // a move that is part of a journey (more legs follow, or it follows one) is played through: no rest at the views it passes
    const pass = chained || plan.current.length > 0;
    const rate = planRise.current ? PLAN_RISE_RATE : pass ? CHAIN_RATE : 1, entry: Entry = chained ? "cut" : "blend";
    const final = () => (plan.current.length ? plan.current[plan.current.length - 1]!.to : step.to);
    setHover(null);
    flying.current = step;
    const shownNow = (t: Omit<Turn, "id">) => { if (flying.current === step) flying.current = null; return push(t); };
    if (!data || !vp || reduceMotion || !r) { jumpTo(final()); return; }
    if (step.to === LOCATION) {
      const sc = shownRef.current?.sidecar, set0 = shotById(origin)?.orbitSet;
      // T4-02 (the second silent Location jump): without the sidecar or the orbit set the pull-up is a dissolve, never a jump
      if (!sc || !set0) { flying.current = null; locationFallback(origin, "location-no-sidecar"); return; }
      const [W, H] = sc.size, to = skyRect(W, H, r.vw, r.vh);
      loadMapModule();        // the map code loads while the camera climbs
      setMoveStatus({ phase: "moving", destinationLabel: LOCATION_PLACE });   // D2: the last leg names the map, not the side it passed
      Promise.race([loadClip(step.url), timeout(CLIP_WAIT_MS)]).then((src) => {
        setMapReady(false); setHandover(skyView(set0, to.width));
        shownNow({ src, url: step.url, from: rectOf(r), to, target: LOCATION, origin, rate, entry, L: lengthOf(step.url) });
        loadClip(reverseClip(step.url), true).catch(() => {});                 // ready to turn back
      }).catch(() => locationFallback(origin, "clip-timeout"));
      return;
    }
    const target = shotById(step.to);
    if (!target) { jumpTo(final()); return; }
    if (target.live && !reduceMotion) loadClip(`/${target.live}`).catch(() => {});
    const { drive, out } = pass && DRIVE_MODE ? legDrive(step.url, chained ? carry.current : null, plan.current.length === 0) : { drive: undefined, out: 0 };
    carry.current = pass ? out : null;
    const token = armToken.current;
    // WP-T3 (E-21): the status line names the move at once; a cue shows at 300 ms if the clip has not arrived (no silent wait).
    // Polish D2: it names where the journey ends (not the side a leg passes on the way), in plain words ("the south side", "the location map").
    const end = final();
    const label = end === LOCATION ? LOCATION_PLACE : placeName(shotById(end) ?? target) ?? target.id;
    setMoveStatus({ phase: "preparing", destinationLabel: label });
    const cue = window.setTimeout(() => {
      if (token !== armToken.current) return;
      dbgEvent("status", { phase: "loading_cue", target: step.to }); setMoveStatus({ phase: "loading_cue" });
      // Skip (spec 12): the awaited move is finished at once with a dissolve to the destination, logged as a user skip
      setSkipHandler(() => {
        if (token !== armToken.current) return;
        setSkipHandler(null);
        dbgEvent("user-skip", { target: step.to });
        setMoveStatus({ phase: "fallback", destinationLabel: label });
        jumpTo(final());
        setMoveStatus({ phase: "idle", destinationLabel: null });
      });
    }, 250);   // WP-X2: was 300 ms; the cue is drawn 250 ms into a wait, so a frozen screen with no word stays under the 300 ms G5 limit
    Promise.race([Promise.all([loadClip(step.url), endLoad(target)]), timeout(CLIP_WAIT_MS)]).then(([src, { sc, m }]) => {
      window.clearTimeout(cue);
      setSkipHandler(null);
      if (token !== armToken.current) return;
      setMoveStatus({ phase: "moving", destinationLabel: label });
      const r1 = stillRect.current ?? r;
      const to = rectFor(sc, m, target, r1.vw, r1.vh);
      const id = shownNow({ src, url: step.url, from: rectOf(r1), to, target: target.id, origin, rate, entry, L: lengthOf(step.url), drive,
        hold: plan.current.length > 0 || !!pending.current || (!!target.live && !reduceMotion && livePlayed.current !== target.id), sc, m });
      loadClip(reverseClip(step.url), true).catch(() => {});
      armNext(to, target.id, id);
    }).catch(() => {
      // WP-T3 (E-20, E-21): the clip is missing or too slow. The still underneath changes to the destination; the fallback is logged.
      window.clearTimeout(cue);
      setSkipHandler(null);
      if (token !== armToken.current) return;
      dbgEvent("fallback", { reason: "clip-timeout", target: step.to, origin });
      setMoveStatus({ phase: "fallback", destinationLabel: label });
      jumpTo(final());
      setMoveStatus({ phase: "idle", destinationLabel: null });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, vp, reduceMotion, rectFor, shotById, push, jumpTo, endLoad]);

  /**
   * Pre-mounts the next leg of a journey while this one plays: its clip is loaded and its first frame presented underneath, paused, so the
   * camera carries on from the frame it holds without a stop. It is released when this move ends (onEnded). Until it is armed the next leg
   * stays in the plan, so a late arm or a change of plan loses no step.
   */
  const armNext = (from: Rect, fromId: string, layerId: number) => {
    if (!DRIVE_MODE) return;
    const nxt = plan.current[0];
    if (!nxt || nxt.to === LOCATION || !data || !vp || reduceMotion) return;
    const target = shotById(nxt.to);
    if (!target) return;
    const token = armToken.current;
    Promise.race([Promise.all([loadClip(nxt.url), endLoad(target)]), timeout(CLIP_WAIT_MS)]).then(([src, { sc, m }]) => {
      if (token !== armToken.current || plan.current[0] !== nxt) return;       // superseded: the plan decides at landing
      const r1 = stillRect.current;
      if (!r1) return;
      plan.current = plan.current.slice(1);
      const { drive, out } = legDrive(nxt.url, carry.current, plan.current.length === 0);
      carry.current = out;
      // the move it waits behind may have ended already (the camera holds on its last frame): then it starts at once
      const released = endedLayer.current === layerId;
      push({ src, url: nxt.url, from, to: rectFor(sc, m, target, r1.vw, r1.vh), target: target.id, origin: fromId, rate: CHAIN_RATE, entry: "cut",
        L: lengthOf(nxt.url), drive, armed: !released, hold: plan.current.length > 0 || !!pending.current, sc, m });
      loadClip(reverseClip(nxt.url), true).catch(() => {});
    }).catch(() => {});
  };

  const travel = useCallback((steps: Step[], origin: string) => {
    if (!steps.length) return false;
    busy.current = true;
    journeyV.current = steps.length > 1 ? journeyCruise(steps.reduce((sum, x) => sum + lengthOf(x.url), 0)) : null;
    plan.current = steps.slice(1);
    runStep(steps[0]!, origin, false);
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runStep]);

  /**
   * Input during a move: turn back when the new destination is nearer from where the move started, in seconds (planner.ts). Turning back
   * brakes to rest on the frame on screen first, then plays the reverse clip from there, so the camera never reverses in one frame.
   */
  const tryReverse = (it: Intent) => {
    const a = active();
    if (!a || !ctl.current || !data || braking.current) return false;
    const p0 = stepsFor(it, a.origin), p1 = stepsFor(it, a.target);
    const prog = ctl.current.progress();
    if (!p0 || prog === null) return false;
    const D = secondsOf(a.url);
    const turnBack = turnBackIsShorter({ elapsed: prog * D, remaining: (1 - prog) * D, brake: BRAKE_MS / 1000,
      fromOrigin: legsSeconds(p0), fromTarget: p1 ? legsSeconds(p1) : Infinity });
    if (!turnBack) return false;
    const url = reverseClip(a.url), back = shotById(a.origin);
    braking.current = true;
    // WP-T3 (E-04): the brake starts at the press, not when the reverse film arrives: the forward move is at rest while the reverse loads
    const brakeDone: Promise<void> = ctl.current ? ctl.current.brake(BRAKE_MS) : Promise.resolve();
    Promise.race([Promise.all([loadClip(url), back ? endLoad(back) : Promise.resolve(null)]), timeout(2000)]).then(([src, e]) => {
      if (active()?.id !== a.id || !ctl.current) { braking.current = false; return; }   // superseded meanwhile
      plan.current = [];
      dropArmed();
      const ctlNow = ctl.current;
      // WP-T3 (E-03, W1-06): every reversal brakes to rest first, in the legacy path too (the frame on screen, not a one-frame flip).
      brakeDone.then(() => {
        braking.current = false;
        if (active()?.id !== a.id) return;                            // superseded meanwhile
        const fr = ctlNow.freeze();
        if (!fr) return;                                               // it reached its end: the input runs from there
        // back up to the map: a new map starts at the camera's view (still in Location, the map on screen is already there and ready)
        if (a.origin === LOCATION && modeRef.current !== "location") { setMapReady(false); setHandover(skyView(shotById(a.target)?.orbitSet ?? "", a.from.width)); }
        // it comes to rest at its origin unless input is waiting (then the journey carries on through it)
        const L = lengthOf(url), V = journeyCruise(L);
        journeyV.current = V; carry.current = V;
        push({ src, url, from: a.to, to: a.from, target: a.origin, origin: a.target, rate: a.rate, entry: "cut", startAt: Math.max(0, fr.d - fr.t),
          hold: a.origin !== LOCATION, sc: e?.sc, m: e?.m, L, drive: DRIVE_MODE ? { L, a: 0, b: V, cap: RATE_CAP, tail: pending.current ? RATE_CAP : 1 } : undefined });
      }).catch(() => { braking.current = false; });
    }).catch(() => {
      // WP-T3 (E-04): the reverse film is missing or slow. Never continue to the far side: brake the forward move to rest on the frame on
      // screen, dissolve it away over the origin still, and log the fallback. A press that was waiting is planned again from the origin.
      braking.current = false;
      if (active()?.id !== a.id) return;
      dbgEvent("fallback", { reason: "reverse-timeout", from: a.target, origin: a.origin });
      const cur = ctl.current;
      const it = pending.current;
      pending.current = null; plan.current = []; dropArmed();
      const finish = () => {
        busy.current = false;
        if (a.origin !== LOCATION && shotRef.current?.id !== a.origin) { const s = shotById(a.origin); if (s) goShot(s); }
        if (cur) cur.dissolve();
        else jumpTo(a.origin);
        if (it) window.setTimeout(() => startRef.current(it), 420);
      };
      brakeDone.then(finish, finish);
    });
    return true;
  };
  const startRef = useRef<(it: Intent) => void>(() => {});
  const start = (it: Intent) => {
    if (it.kind === "images") { leaveRef.current(); return; }
    const cur = shotRef.current;
    if (!cur || modeRef.current !== "hero") return;
    if (travel(reduceMotion ? [] : stepsFor(it, cur.id) ?? [], cur.id)) return;
    if (it.kind === "location") {
      // WP-Q1 (E-24): a shot with no orbit set (TOPA, TOPB, TOPC) plans no pull-up, and the switch used to cut straight to the map with no
      // event. It is now the logged dissolve of the T4-02 path. Reduced motion keeps the immediate switch (its own contract, L-02).
      if (reduceMotion || !data || !vp) setView("location");
      else locationFallback(cur.id, "location-no-orbit");
    } else { const t = shotById(it.id); if (t && t.id !== cur.id) goShot(t); }
  };
  /** Every button, key and swipe that moves the camera comes through here. */
  const act = (it: Intent) => {
    // WP-T3 (NEW-1, NEW-2): a new destination the buyer chose cancels any plan or story intent still waiting on a move (see useOverlayIntents).
    if (!ownIntent.current) userIntent.current?.();
    if (!busy.current) {
      // N6 (N-T4): the moves are rendered in Day. A time-of-day still first fades back to Day, the move plays, and the preset fades in
      // again where the camera lands (if that view has it), so no move starts or ends on a jump in light.
      if (tod.dimThen(it, startRef)) return;
      start(it); return;
    }
    pending.current = it;
    const a = active();
    if (a && !a.hold && a.target !== LOCATION) setLayer(a.id, { hold: true });
    if (tryReverse(it)) return;
    // the destination is planned at landing (onLanded); the move on screen carries on into it without a stop
    if (it.kind !== "images" && a) chainInto(stepsFor(it, a.target) ?? []);
  };
  const actRef = useRef(act);
  actRef.current = act;
  startRef.current = start;
  // WP-T3 (J-19): browser Back or Forward during a move is resolved by the move: brake, reverse to the state the URL names, then apply.
  useEffect(() => {
    popGate.hold = (sel, apply) => {
      const cur = shotRef.current, st = useSelectionStore.getState();
      if (!busy.current || !cur || modeRef.current !== "hero" || !data || !vp || reduceMotion) return false;
      // T4-03 (T3-09): no move joins two towers (or a tower and the overview). The move on screen is braked to rest on its frame, dissolved
      // away, and only then is the popped state applied (a cross-fade, not a cut in the middle of a move). Logged as a fallback.
      if (sel.tower !== st.tower) {
        dbgEvent("fallback", { reason: "pop-tower", from: cur.id, tower: sel.tower ?? null });
        const c = ctl.current, a = active();
        armToken.current++; plan.current = []; pending.current = null; flying.current = null; dropArmed();
        busy.current = false;
        const applyNow = () => { setMoveStatus({ phase: "idle", destinationLabel: null, since: 0 }); apply(); };
        if (c && a && !a.live) { c.brake(BRAKE_MS).then(() => { c.dissolve(); applyNow(); }, applyNow); }
        else applyNow();
        return true;
      }
      const want = sel.shot ? shotById(sel.shot) : resolveShot(data.shots, null, vp.orientation);
      if (!want || want.id === cur.id) return false;
      popApply.current = apply;
      window.setTimeout(() => { if (popApply.current === apply) { popApply.current = null; dbgEvent("fallback", { reason: "pop-timeout", target: want.id }); apply(); } }, 2500);
      actRef.current(want.stop !== undefined ? { kind: "stop", id: want.id } : { kind: "view", id: want.id });
      return true;
    };
    return () => { popGate.hold = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, vp, reduceMotion, shotById]);

  // Layer events.
  const onShown = (t: Turn) => {
    setMoves((ms) => ms.filter((x) => x.id >= t.id));               // the frames held underneath are no longer needed
    if (t.target !== LOCATION && !t.live) { const s = shotById(t.target); if (s && shotRef.current?.id !== s.id) goShot(s); }
  };
  const onEnded = (t: Turn) => {
    endedLayer.current = t.id;
    if (t.target === LOCATION && active()?.id === t.id) setView("location");
    // the move that waits behind this one starts now, from the frame it holds (unless input changed the plan: it is planned at landing)
    const arm = armedLayer();
    if (arm && active()?.id === t.id) { if (pending.current) dropArmed(); else setLayer(arm.id, { armed: false }); }
  };
  const onLanded = (t: Turn) => {
    if (t.live || active()?.id !== t.id) return;
    if (t.target === LOCATION) { if (pending.current?.kind === "location") pending.current = null; return; }
    const it = pending.current;
    pending.current = null;
    if (it) {
      const st = stepsFor(it, t.target) ?? [];
      if (it.kind === "location" && !st.length) { jumpTo(LOCATION); return; }
      plan.current = st;
      dropArmed();
    }
    if (armedLayer()) return;                                         // the next move is already on its way (see armNext)
    const next = plan.current.shift();
    if (next) { runStep(next, t.target, true); return; }
    busy.current = false;
    setMoveStatus({ phase: "idle", destinationLabel: null, since: 0 });
    flushPop();
    // A live view: its own clip continues from this exact frame (the fly holds it until the clip is showing).
    const s = shotById(t.target);
    if (s?.live && !reduceMotion && livePlayed.current !== s.id && t.hold) {
      livePlayed.current = s.id;
      loadClip(`/${s.live}`).then((src) => push({ src, url: "", from: t.to, to: t.to, target: s.id, origin: s.id, entry: "cut", live: true }))
        .catch(() => setLayer(t.id, { hold: false }));
      return;
    }
    if (t.hold) setLayer(t.id, { hold: false });
  };
  const onDone = (t: Turn) => {
    setMoves((ms) => ms.filter((x) => x.id !== t.id));
    if (t.origin === LOCATION && !t.live && t.afterShot && shotRef.current?.id !== t.afterShot.id) goShot(t.afterShot);
    if (!t.live && !busy.current) flushPop();
    if (t.target !== LOCATION || t.live) return;
    busy.current = false; plan.current = [];
    setMoveStatus({ phase: "idle", destinationLabel: null, since: 0 });   // D2: arrived on the map: nothing is moving any more
    const it = pending.current;
    pending.current = null;
    if (it?.kind === "images") window.setTimeout(() => actRef.current({ kind: "images" }), 0);
  };
  const onFail = (t: Turn) => {
    if (t.live) { setMoves((ms) => ms.filter((x) => x.id !== t.id)); return; }
    dbgEvent("fallback", { reason: "clip-error", target: t.target, origin: t.origin });
    setMoveStatus({ phase: "fallback", destinationLabel: null });
    armToken.current++;
    jumpTo(plan.current.length ? plan.current[plan.current.length - 1]!.to : t.target);
    setMoveStatus({ phase: "idle", destinationLabel: null });
  };

  // The mode effect (Location hand-over states) and the retarget effect (a tower or floor chosen during a move), in their original order.
  useEffect(() => {
    // WP-X2 (stress ST-01, phone): the buyer left Location while the map was flying back to the camera's view. The map unmounts with the
    // mode, so its hand-back callback (onMapLeft) never fires and the way-back move would wait forever (busy stays set, every later press
    // waits). The way-back move is played now from the clip it already holds.
    if (mode !== "location" && returning.current) { const r = returning.current; returning.current = null; push({ ...r, hold: r.hold || !!pending.current }); }
    if (mode === "hero") { setHandover(null); setLeaving(null); setMapReady(false); }
    else setReadyCam(null);                       // the still is unmounted in Location; it counts as ready again only once re-shown
    if (mode === "location" && locFadeIn.current) {
      locFadeIn.current = false;
      document.querySelector<HTMLElement>(".locmap")?.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: LOCATION_FADE_MS, easing: "ease-out" });
    }
  }, [mode]);

  // A tower or floor chosen during a move (or the phone sheet resized under a gallery view): the move lands on the new framing,
  // eased in like the still's lens push.
  useEffect(() => {
    const a = active(), r = stillRect.current;
    if (!a || !a.sc || !a.m || a.target === LOCATION || !r) return;
    const tgt = shotById(a.target);
    if (!tgt) return;
    const to = rectFor(a.sc, a.m, tgt, r.vw, r.vh);
    if (Math.abs(to.left - a.to.left) + Math.abs(to.top - a.to.top) + Math.abs(to.width - a.to.width) > 0.5) setLayer(a.id, { to });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tower, floor, phone, panelH]);

  return {
    moves, movesRef, moving, busy, pending, plan, flying, braking, ctl, userIntent, ownIntent, planRise, popApply,
    handover, setHandover, leaving, setLeaving, mapReady, setMapReady, mapReadyRef, returning,
    shotById, endLoad, act, actRef, setLayer, push, active, armedLayer, dropArmed,
    stepsFor, heading, chainInto, jumpTo, onShown, onEnded, onLanded, onDone, onFail,
  };
}
