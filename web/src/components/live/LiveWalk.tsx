"use client";

/*
 * Live 3D walkthrough in the buyer journey (fix phase G). The baked simplex v2 (lib/live3d/viewer.ts) is the engine of the existing
 * `view=tour` state: no new URL state, no page load. It is used only where lib/live3d/support.ts says so; in every other case, and whenever it
 * cannot start, `fallback` (the walkthrough that existed before) is rendered instead.
 *
 *  - Room: `room=s5` in the URL starts the camera in that room, and walking into a room writes it back (history replace, like the panorama tour).
 *  - Exit (the context bar, the Exit button, a second Esc) calls onExit, which the parent turns into the exact view the buyer came from.
 *    The first Esc only stops the walk. Browser Back is the app's own ladder.
 *  - The bridge is released as soon as this layer is on screen (it shows its own loading state), so the glide never waits on the download.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { DoorFeedback, LightState, LoadInfo, Viewer } from "@/lib/live3d/viewer";
import LiveLoader from "./LiveLoader";
import { setWalkChrome } from "@/lib/tour2/chrome";
import { webgl2Available } from "@/lib/live3d/support";
import { createPerfDetector, SLOW_DISMISSED_KEY } from "@/lib/live3d/perf";
import { releasePrefetch } from "@/lib/live3d/prefetch";
import { audioAttach, audioAuto, audioDebug, audioDetach, audioTap, sink as audioSink } from "@/lib/live3d/audio";
import { fmtSize } from "@/components/plan/PlanDrawing";  // P2 fix FPL-02: typographic primes for dimensions
import SoundControl from "./SoundControl";
import { takeWalkRequest } from "@/lib/presenter/walkRequest";
import { setLastRoom } from "@/lib/walk/lastRoom";
import { NORTH_OFFSET_DEG, trueBearing, wind } from "@/lib/data/bearing";
import { CHIP_POSES } from "@/lib/live3d/chipPoses";
import LiftOverlay, { LIFT_CSS } from "./LiftOverlay";
import { armLiftRequests, liftPlayed, liftRequested, liftSearch, markLiftPlayed, takeLiftRequest } from "@/lib/live3d/liftEntry";
import { floorOfHome, shouldPlayLift } from "@/lib/live3d/liftTimeline";

const ORDER = ["S0", "S1", "S3", "S4", "S5", "S10", "S9", "S7", "S8", "S6"];
const LABEL: Record<string, string> = { P1: "Passage", S0: "Arrival court", S1: "Vestibule", S3: "Living", S4: "Dining", S5: "Kitchen", S10: "Bedroom 3", S9: "Bedroom 1", S7: "Bedroom 2", S8: "Toilet 2", S6: "Balcony" };
// opening views chosen by eye at 1440 x 900 (plan metres, heading in the viewer's own degrees); a room without one opens along its longest sight line
const CURATED_VIEW: Record<string, { xy: [number, number]; yaw: number; pitch?: number }> = Object.fromEntries(Object.values(CHIP_POSES).map((p) => [p.node, { xy: [p.x, p.y] as [number, number], yaw: p.yaw, pitch: p.pitch }]));   // a link, a refresh or a plan room opens in the same settled pose the room chip ends in, which is also what the plan's view cone draws (lib/data/planRooms.ts)
const SLOW_MS = 8000, STALL_MS = 20000;   // slow: a longer message; stalled: no new bytes for 20 s, so offer a retry. W1: there is no cap that lets the buyer into blocky walls; the loader holds while bytes move
const LIFT_BRIDGE_CAP_MS = 5000;           // W3: with a lift ride the bridge waits for the cab's first frame, but never longer than this (a slow shell download shows the old loader)
armLiftRequests();                         // W3: remembers the buyer's "Step inside" press (the lift plays only for that entry)
let activeWalks = 0;                       // W1: mounted walk layers (a development double mount must not drop the warm-up copies under the second one)
// W1: quiet top chrome once the buyer is walking: the breadcrumb row and the prototype tag step back (still there, full on hover or focus); the stylesheet for it lives here
const LW_CSS = `
.lw .lw-help.lw-controls { width: auto; padding: 0 14px 0 10px; gap: 8px; display: inline-flex; align-items: center; font: 500 12.5px/1 var(--sans); }
.lw .lw-help.lw-controls i { font-style: normal; display: inline-grid; place-items: center; width: 18px; height: 18px; border-radius: 999px; background: rgba(255, 255, 255, 0.22); font-weight: 600; font-size: 11px; }
.lw.is-lift-wait { background: transparent; }
.lw.is-lift-wait .lw-stage { opacity: 0; }
.lw.is-calm .lw-hint.lw-first { opacity: 1; }
.lw.is-calm .lw-help.lw-controls { opacity: 0.6; }
.lw-toast { position: absolute; z-index: 7; left: 50%; bottom: 196px; transform: translateX(-50%); max-width: min(420px, calc(100vw - 32px)); margin: 0; padding: 9px 16px; border-radius: 14px; color: #fff; font-size: 14px; text-align: center; background: rgba(16, 22, 32, 0.62); animation: lw-in 200ms var(--ease-out, ease) both; }
.lw-soft { position: absolute; z-index: 6; right: 20px; top: 124px; max-width: 300px; margin: 0; padding: 10px 14px; border-radius: 14px; color: #fff; font-size: 13px; line-height: 1.4; background: rgba(16, 22, 32, 0.6); }
.lw-soft p { margin: 0 0 6px; } .lw-soft button { font: inherit; font-size: 12.5px; padding: 5px 12px; border: 0; border-radius: 999px; cursor: pointer; color: #fff; background: rgba(255, 255, 255, 0.2); }
.lw-soft button:hover { background: rgba(255, 255, 255, 0.32); } .lw-soft button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; } .lw-soft button:disabled { opacity: 0.6; cursor: default; }
html[data-walk-quiet] .ctx-crumbs, html[data-walk-quiet] .ctx-tag { opacity: 0.4; transition: opacity 600ms ease; }
html[data-walk-quiet] .ctx-crumbs:hover, html[data-walk-quiet] .ctx-crumbs:focus-within, html[data-walk-quiet] .ctx-tag:hover { opacity: 1; }
@media (prefers-reduced-motion: reduce) { .lw-toast { animation: none; } html[data-walk-quiet] .ctx-crumbs, html[data-walk-quiet] .ctx-tag { transition: none; } }
`;
// The line under the room's name. Sizes are the ones printed on the official sales plan (data/plans/simplex.json), nothing measured or assumed. Two facts beyond the name: Bedroom 1 has the wardrobe wall (it is in the model and was already named), and Toilet 2 is entered from Bedroom 2 (the door in the model has Bedroom 2 on one side and Toilet 2 on the other).
const SIZE: Record<string, string> = { P1: "to Bedroom 2", S0: "15'6\" × 19'0\"", S1: "7'6\" × 7'0\"", S3: "living and dining · 14'0\" × 23'0\"", S5: "12'6\" × 9'9\"", S9: "11'3\" × 11'0\" · with wardrobe", S7: "17'0\" × 12'3\" · Toilet 2 opens off it", S10: "11'0\" × 16'0\"", S8: "opens off Bedroom 2", S6: "east balcony" };
// the viewer reports the room it is in; the URL and the room chips use the plan's node ids (nav.json aliases; a room without a node has no id)
const NODE_OF_ROOM: Record<string, string> = { "arrival-court": "S0", vestibule: "S1", "living-dining": "S3", kitchen: "S5", "toilet-2": "S8", "bedroom-1": "S9", "bedroom-2": "S7", "bedroom-3": "S10", "balcony-east": "S6", "balcony-south": "S6" };

// the rooms the mini-plan draws as buttons: nav room id, walk stop, the short name written on the plan (null: the room is a button without a name), type size in metres
const MAP_ROOMS: [string, string, string | null, number][] = [
  ["arrival-court", "S0", "Arrival", 0.6], ["vestibule", "S1", "Entry", 0.5], ["living-dining", "S3", "Living & dining", 0.62], ["kitchen", "S5", "Kitchen", 0.56],
  ["bedroom-1", "S9", "Bed 1", 0.58], ["bedroom-2", "S7", "Bed 2", 0.62], ["bedroom-3", "S10", "Bed 3", 0.58], ["toilet-2", "S8", "WC 2", 0.5],
  ["balcony-east", "S6", null, 0.5], ["balcony-south", "S6", "Balcony", 0.5],
];

interface Props {
  room: string | null;
  onRoom: (room: string) => void;
  onExit: () => void;
  exitLabel: string;
  onReady?: (ready: boolean) => void;
  /** The buyer chose the photo walkthrough from the slow-device message: the page writes ?walk=pano. Without it this layer shows `fallback` itself. */
  onUsePhoto?: () => void;
  /** Sprint 2: the real view for this home (the existing view page), offered while the walker is on the balcony. */
  onOutlook?: () => void;
  /** The home's own data (real register values): shown on the poster while the model loads and on the plate beside the main door. */
  home?: { title: string; sub: string };
  /** W3: the home's floor and the tower's floors from the register, for the lift's display and panel. Without it the floor is read from `home.sub` ("Floor 12") and only that floor is drawn. */
  liftFloors?: { floor: number | null; levels?: number[] };
  fallback: ReactNode;
}

export default function LiveWalk({ room, onRoom, onExit, exitLabel, onReady, onUsePhoto, onOutlook, home, liftFloors, fallback }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<"loading" | "lift" | "live" | "fallback">(() => (typeof document !== "undefined" && !webgl2Available() ? "fallback" : "loading"));
  const [v, setV] = useState<Viewer | null>(null);
  const [prog, setProg] = useState(0);
  const [info, setInfo] = useState<LoadInfo | null>(null);   // the viewer's real loading stage and bytes (for the loader)
  const [stalled, setStalled] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const lastMove = useRef(0);
  const [here, setHere] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const [light, setLight] = useState<LightState | null>(null);   // W1: the final light map: null until the viewer reports, "failed" shows the soft-lighting notice
  const [lightBusy, setLightBusy] = useState(false);
  const [doorFb, setDoorFb] = useState<DoorFeedback | null>(null);
  const fbT = useRef<ReturnType<typeof setTimeout>>(undefined);
  const rootRef = useRef<HTMLDivElement>(null);
  const [struggling, setStruggling] = useState(false);  // sustained poor frame rate: offer the panorama (the buyer chooses)
  const [chose, setChose] = useState(false);            // the buyer moved to the panorama from this layer: offer the way back
  const [auto, setAuto] = useState(() => typeof document !== "undefined" && !webgl2Available());   // live 3D could not start (no WebGL2, or the download failed)
  const [door, setDoorPrompt] = useState<{ id: string; label: string; open: boolean; held?: boolean } | null>(null);
  const [pose, setPose] = useState<{ x: number; y: number; yaw: number } | null>(null);
  // Sprint 3 (3.3): leaving fades the walk out (0.24 s) before the parent swaps the view, so the exit is not a cut; no fade under reduced motion.
  const [exiting, setExiting] = useState(false);
  const exitingRef = useRef(false);
  const exitRef = useRef(onExit);
  exitRef.current = () => {
    if (exitingRef.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { onExit(); return; }
    exitingRef.current = true; setExiting(true);
    exitTimers.current.push(setTimeout(() => { onExit(); exitTimers.current.push(setTimeout(() => { exitingRef.current = false; setExiting(false); }, 800)); }, 240));
  };
  // Audit 2026-12-17: Back (or any other unmount) during the 0.24 s fade used to run onExit afterwards, a second exit on a view the buyer was already on
  const exitTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => { exitTimers.current.forEach(clearTimeout); exitTimers.current = []; }, []);
  // Audit 2026-12-17: the GL context was lost (GPU reset, memory pressure). The first two losses in a minute build a fresh viewer in place; a third means the device cannot hold the scene, so the photo walkthrough opens.
  const losses = useRef<number[]>([]);
  const onContextLostRef = useRef<() => void>(() => {});
  onContextLostRef.current = () => {
    const now = Date.now();
    losses.current = [...losses.current.filter((t) => now - t < 60_000), now];
    if (losses.current.length > 2) { setAuto(true); setPhase("fallback"); return; }
    setV(null); setProg(0); setInfo(null); setLight(null); setStalled(false); setPhase("loading"); setAttempt((a) => a + 1);
  };
  const roomRef = useRef(onRoom); roomRef.current = onRoom;
  const doorT = useRef<ReturnType<typeof setTimeout>>(undefined), roomT = useRef<ReturnType<typeof setTimeout>>(undefined);
  const startRoom = useRef(room);          // the room the URL named when the walk opened
  // W3: does this mount play the private-lift ride? Decided once, from the buyer's own "Step inside" press (peek: a development double mount asks twice; the request is taken when the ride starts)
  const wantLift = useRef<boolean | null>(null);
  if (wantLift.current === null && typeof window !== "undefined") wantLift.current = webgl2Available() && shouldPlayLift({ search: liftSearch(), room, requested: liftRequested(), playedThisSession: liftPlayed() });
  const viaLift = useRef(false);            // the walk was entered through the lift: no loader dissolve at the hand-off
  const [liftReadyState, setLiftReadyState] = useState(false);
  const liftFloorsRef = useRef(liftFloors); liftFloorsRef.current = liftFloors;
  // the controls strip is full until the buyer has walked or looked once, then it steps back (still there, quieter; full again on hover)
  const [learned, setLearned] = useState(false);
  // Sprint 1 (A): the poster stays over the live view for a moment and fades out, so the arrival is a dissolve and not a cut
  const [leaving, setLeaving] = useState(false);
  // Sprint 1 (D): the controls strip is shown for a few seconds, then folds into a small help control that opens it again
  const [helpOpen, setHelpOpen] = useState(true);
  const [reopened, setReopened] = useState(false);   // W1: the buyer asked for the controls again: they stay for 9 s
  const homeRef = useRef(home); homeRef.current = home;
  // Sprint 2 (2.3): after a few quiet seconds the secondary controls step back (still there, still keyboard-reachable); any pointer move, key or touch brings them back
  const [calm, setCalm] = useState(false);

  // release the bridge: this layer owns the wait. The parent's bridge hook resets "ready" in the same commit that mounts this layer (a plan -> walkthrough
  // move starts a fresh bridge), so the release is repeated once the commit has settled; otherwise the bridge would hold over the live view for good.
  useEffect(() => {
    if (phase === "live" || phase === "fallback") return;
    // W3: with a lift ride the bridge's push dissolves into the cab, so it is released when the cab is on screen (phase "lift"), or after a cap if the shell is slow
    if (phase === "loading" && wantLift.current) { const c = setTimeout(() => onReady?.(true), LIFT_BRIDGE_CAP_MS); return () => clearTimeout(c); }
    onReady?.(true);
    const t = [setTimeout(() => onReady?.(true), 0), setTimeout(() => onReady?.(true), 150)];
    return () => t.forEach(clearTimeout);
  }, [phase, onReady]);
  const waiting = phase === "loading" || (phase === "lift" && !liftReadyState);   // W3: the loader's own waiting rules also apply while the ride holds for the scene
  useEffect(() => { if (!waiting) return; const t = setTimeout(() => setSlow(true), SLOW_MS); return () => clearTimeout(t); }, [waiting, attempt]);
  // a load that moves no bytes for STALL_MS is not a slow one: say so and offer a retry (the photo walkthrough is always offered)
  useEffect(() => {
    if (!waiting) return;
    lastMove.current = Date.now();
    const t = setInterval(() => { if (Date.now() - lastMove.current > STALL_MS) setStalled(true); }, 1000);
    return () => clearInterval(t);
  }, [waiting, attempt]);
  // a download that has hung is still registered inside three's loader, so starting a second viewer in the same page would wait on the same dead request: retry is a reload of the same address (view=tour&walk=live is in it, so it comes back to this walk)
  const retryLoad = () => { window.location.reload(); };
  // the poster dissolves over 0.9 s once the live view is ready (none under reduced motion)
  useEffect(() => {
    if (phase !== "live") return;
    if (viaLift.current) return;                       // W3: the ride was the arrival: there is no loader to dissolve
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setLeaving(true);
    const t = setTimeout(() => setLeaving(false), 950);
    return () => clearTimeout(t);
  }, [phase]);
  // W1 (audit D-5): the controls strip stays until the buyer has actually walked, looked or pressed a button (not a fixed 7 s), then folds into the labelled Controls button,
  // which opens it again for 9 s. Reduced motion changes nothing here (no motion is involved).
  useEffect(() => {
    if (phase !== "live" || !helpOpen) return;
    const ms = reopened ? 9000 : learned ? 1500 : null;
    if (ms === null) return;
    const t = setTimeout(() => { setHelpOpen(false); setReopened(false); }, ms);
    return () => clearTimeout(t);
  }, [phase, helpOpen, learned, reopened]);
  // W1 (audit D-4, D-6): the breadcrumb row and the prototype tag step back once the buyer is walking (a flag on <html>, read by LW_CSS)
  useEffect(() => {
    if (phase !== "live") return;
    const quiet = learned || calm;
    document.documentElement.toggleAttribute("data-walk-quiet", quiet);
    return () => document.documentElement.removeAttribute("data-walk-quiet");
  }, [phase, learned, calm]);

  useEffect(() => {
    if (phase === "fallback") return;
    const el = box.current;
    if (!el) return;
    let dead = false, vv: Viewer | null = null;
    const ctl = new AbortController();
    activeWalks++;
    (async () => {
      try {
        const { createViewer } = await import("@/lib/live3d/viewer");
        // W1 (audit E): a development double mount (mount, cleanup, mount in one task) cancels the first effect before this point, so only one viewer, one 16 MB load and one KTX2 loader exist
        if (dead) return;
        const x = await createViewer({
          container: el, onProgress: setProg, plate: homeRef.current, audio: audioSink, signal: ctl.signal,
          onLightmap: (st) => { if (!dead) setLight(st); },
          onDoorFeedback: (f) => { if (dead) return; clearTimeout(fbT.current); setDoorFb(f); fbT.current = setTimeout(() => setDoorFb(null), f.kind === "opening" || f.kind === "closing" ? 1100 : f.kind === "far" || f.kind === "aside" || f.kind === "nodoor" ? 2200 : 3200); },
          onContextLost: () => { if (dead) return; onContextLostRef.current(); },
          onLiftEnd: () => { if (dead) return; audioAttach(); audioAuto(); setPhase("live"); },
          onLiftBack: () => { if (!dead) exitRef.current(); },
          onLoad: (s) => { setInfo((o) => { if (!o || o.stage !== s.stage || s.loaded !== o.loaded) lastMove.current = Date.now(); return s; }); setStalled(false); },
          // a threshold is briefly "no room" and a door prompt briefly drops while the walker passes through: hold each for a moment so the panel and the button
          // do not unmount and remount (a visible flash). A new room or a different door replaces the old at once.
          onDoorPrompt: (d) => { clearTimeout(doorT.current); if (d) setDoorPrompt(d); else doorT.current = setTimeout(() => setDoorPrompt(null), 450); },
          onRoom: (id) => { const n = id ? NODE_OF_ROOM[id] ?? null : null; clearTimeout(roomT.current); if (n) setHere(n); else roomT.current = setTimeout(() => setHere(null), 600); },
        });
        if (dead) { x.dispose(); return; }
        vv = x;
        // The walk opens in the living room, looking across the sofa group, the oak-fluted media wall and the corner glazing (chosen by comparing views in the browser,
        // docs/amaya-next-phase-impl-2026-12-10/PASS3_REPORT.md). The arrival court stays one press away (room chips, Next, the plan). A link, a refresh or a plan room that names a room opens there.
        // W3: the buyer's own "Step inside" plays the private-lift ride: the cab shows as soon as the shell has rendered, the furniture and the final light map load while it rides, and the
        // doors open (onto the existing arrival court, the walk's start pose) only when the scene is ready. If the ride cannot be built the walk opens as it always did.
        if (wantLift.current) {
          takeLiftRequest(); markLiftPlayed(); wantLift.current = false;
          const lf = liftFloorsRef.current, floor = lf ? lf.floor : floorOfHome(homeRef.current?.sub);
          if (x.lift.start({ floor, levels: lf?.levels, title: homeRef.current?.title, reduced: window.matchMedia("(prefers-reduced-motion: reduce)").matches })) {
            viaLift.current = true;
            if (process.env.NEXT_PUBLIC_AMAYA_DEV_HOOKS === "1") { (window as unknown as { __liveWalk?: Viewer }).__liveWalk = x; (window as unknown as { __liveAudio?: typeof audioDebug }).__liveAudio = audioDebug; (window as unknown as { __liveAudioTap?: typeof audioTap }).__liveAudioTap = audioTap; }
            setV(x); setPhase("lift");
            void x.ready.then(() => { if (dead) return; const ls = x.lightState(); setLight(ls === "final" ? "final" : "failed"); void releasePrefetch(); x.lift.setReady(true); setLiftReadyState(true); }).catch((e) => { if (dead) return; console.warn("live 3D unavailable, using the panorama walkthrough:", e instanceof Error ? e.message : e); setAuto(true); setPhase("fallback"); }); 
            return;
          }
        }
        const want = startRoom.current?.toUpperCase() ?? (liftSearch() === "?lift=0" ? "S0" : "S3");   // W3: ?lift=0 (no ride) opens at the arrival court, as a room=s0 link does
        const node = x.nav.nodes.find((n) => n.id === want);
        const curated = CURATED_VIEW[want];
        if (curated) { x.teleport(curated.xy, curated.yaw); if (curated.pitch) x.setYaw(curated.yaw, curated.pitch); }
        else if (node) x.teleport(node.xy, x.arrivalHeading(node.xy[0], node.xy[1]));   // a stop without a settled pose (S2) opens looking along its longest clear sight line
        if (process.env.NEXT_PUBLIC_AMAYA_DEV_HOOKS === "1") { (window as unknown as { __liveWalk?: Viewer }).__liveWalk = x; (window as unknown as { __liveAudio?: typeof audioDebug }).__liveAudio = audioDebug; (window as unknown as { __liveAudioTap?: typeof audioTap }).__liveAudioTap = audioTap; }   // test aid: inlined at build, so absent from a buyer build
        setV(x);
        // W1 (audit C-02..C-04): the loader holds until the furniture and the final light map are in. It is the loader's own stall detector (STALL_MS without new bytes: retry offered) that
        // speaks when the network stops; there is no timer that lets the buyer into the low-resolution light map. If the final light map failed after its retries the buyer enters with the soft-lighting notice.
        await x.ready;
        void releasePrefetch();       // the viewer has the files: free the warm-up copies
        if (dead) return;
        x.lift.setReady(true); setLiftReadyState(true);        // W3: a later "Replay the lift" may open its doors at once
        const ls = x.lightState(); setLight(ls === "final" ? "final" : "failed");
        audioAttach(); audioAuto();   // sound is on by default: it starts as soon as the walk is live (the click that opened the walk is the gesture the browser needs); a visitor who muted stays muted
        setPhase("live");
      } catch (e) {
        if (dead || (e instanceof DOMException && e.name === "AbortError")) return;
        console.warn("live 3D unavailable, using the panorama walkthrough:", e instanceof Error ? e.message : e);
        setAuto(true);
        setPhase("fallback");
      }
    })();
    return () => { dead = true; ctl.abort(); activeWalks--; setTimeout(() => { if (activeWalks === 0) void releasePrefetch(); }, 1500); clearTimeout(fbT.current); clearTimeout(doorT.current); clearTimeout(roomT.current); audioDetach(); vv?.dispose(); if (process.env.NEXT_PUBLIC_AMAYA_DEV_HOOKS === "1") delete (window as unknown as { __liveWalk?: Viewer }).__liveWalk; };
  }, [phase === "fallback", attempt]);   // eslint-disable-line react-hooks/exhaustive-deps

  // sustained poor performance: sample real frame cadence after the loader releases (see lib/live3d/perf.ts). Message only; the buyer decides.
  useEffect(() => {
    if (phase !== "live") return;
    try { if (sessionStorage.getItem(SLOW_DISMISSED_KEY)) return; } catch { /* storage blocked: still monitor */ }
    const det = createPerfDetector(undefined, { capHit: false });
    let raf = 0, dead = false;
    const hiddenNow = () => document.visibilityState !== "visible" || !document.hasFocus();
    const loop = (t: number) => {
      if (dead) return;
      if (det.frame(t, hiddenNow()) === "slow") { setStruggling(true); return; }
      raf = requestAnimationFrame(loop);
    };
    const vis = () => det.pause();
    document.addEventListener("visibilitychange", vis); window.addEventListener("blur", vis); window.addEventListener("focus", vis);
    if (process.env.NEXT_PUBLIC_AMAYA_DEV_HOOKS === "1") (window as unknown as { __liveWalkPerf?: unknown }).__liveWalkPerf = det;
    raf = requestAnimationFrame(loop);
    return () => { dead = true; cancelAnimationFrame(raf); document.removeEventListener("visibilitychange", vis); window.removeEventListener("blur", vis); window.removeEventListener("focus", vis); if (process.env.NEXT_PUBLIC_AMAYA_DEV_HOOKS === "1") delete (window as unknown as { __liveWalkPerf?: unknown }).__liveWalkPerf; };
  }, [phase]);
  const dismissSlow = (leave: boolean) => { try { sessionStorage.setItem(SLOW_DISMISSED_KEY, "1"); } catch { /* ignore */ } setStruggling(false); if (leave) { if (onUsePhoto) onUsePhoto(); else { setChose(true); setPhase("fallback"); } } };

  useEffect(() => {
    if (phase !== "live") return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let t: ReturnType<typeof setTimeout> | undefined;
    const arm = () => { setCalm(false); clearTimeout(t); t = setTimeout(() => { if (!document.querySelector("[role=dialog]")) setCalm(true); }, 4500); };
    arm();
    const ev: (keyof WindowEventMap)[] = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"];
    if (reduce) return () => clearTimeout(t);              // reduced motion: the controls stay as they are
    ev.forEach((e) => window.addEventListener(e, arm, { passive: true }));
    return () => { clearTimeout(t); ev.forEach((e) => window.removeEventListener(e, arm)); };
  }, [phase]);

  // the mini-plan follows the walker
  useEffect(() => {
    if (phase !== "live" || !v) return;
    const t = setInterval(() => { const s = v.state(); setPose((o) => (o && Math.abs(o.x - s.x) < 0.02 && Math.abs(o.y - s.y) < 0.02 && Math.abs(o.yaw - s.yawDeg) < 1 ? o : { x: s.x, y: s.y, yaw: s.yawDeg })); }, 120);
    return () => clearInterval(t);
  }, [phase, v]);
  const plan = useMemo(() => {
    if (!v) return null;
    const polys = v.nav.obstacles.filter((o) => o.z1 >= 2 && o.z0 <= 0.3 && !o.n.startsWith("door_")).map((o) => o.hull.map((p) => `${p[0].toFixed(2)},${(-p[1]).toFixed(2)}`).join(" "));
    const xs = v.nav.rooms.flatMap((r) => [r.rect[0], r.rect[2]]), ys = v.nav.rooms.flatMap((r) => [r.rect[1], r.rect[3]]);
    return { polys, vb: [Math.min(...xs) - 0.3, -Math.max(...ys) - 0.3, Math.max(...xs) - Math.min(...xs) + 0.6, Math.max(...ys) - Math.min(...ys) + 0.6] as const };
  }, [v]);
  // Living and dining are one room (one plan rectangle) with two stops: tell them apart by which stop the walker is nearer, or "Next" would point at Dining for ever
  const cur = (() => { if (here !== "S3" || !v || !pose) return here; const d = (id: string) => { const n = v.nav.nodes.find((q) => q.id === id); return n ? Math.hypot(n.xy[0] - pose.x, n.xy[1] - pose.y) : 99; }; return d("S4") < d("S3") ? "S4" : "S3"; })();
  // the address, the last-visited room and the crumb follow the same stop as the chips (a Dining link must not turn into a Living one)
  const curPlaced = cur !== "P1" && !(here === "S3" && !pose) ? cur : null;
  useEffect(() => { if (curPlaced) { roomRef.current(curPlaced.toLowerCase()); setLastRoom(curPlaced.toLowerCase()); } }, [curPlaced]);
  const idx = cur ? ORDER.indexOf(cur) : -1, next = cur === "P1" ? "S7" : ORDER[(idx + 1) % ORDER.length]!;

  // the context bar: room crumb and the exit
  useEffect(() => {
    if (phase === "fallback") return;
    setWalkChrome({ room: cur && LABEL[cur] ? LABEL[cur]! : null, levels: null, tag: "prototype", exitLabel, onLevel: () => {}, onStart: () => { v?.walkTo("S0"); }, onExit: () => exitRef.current() });
    return () => setWalkChrome(null);
  }, [phase, cur, v, exitLabel]);

  // Esc: stop the walk; a second Esc leaves. Captured so the app's own Esc ladder does not also run.
  // W6: the presenter asks the walk to go to a stop (the same walk the room dock gives)
  useEffect(() => {
    if (phase !== "live" || !v) return;
    const go = (e: Event) => { const n = (e as CustomEvent<{ node?: string }>).detail?.node; if (n) { takeWalkRequest(); v.walkTo(n); } };
    const waiting = takeWalkRequest(); if (waiting) v.walkTo(waiting);          // asked for before the walk was up
    window.addEventListener("amaya:walk-to", go);
    return () => window.removeEventListener("amaya:walk-to", go);
  }, [phase, v]);

  useEffect(() => {
    if (phase !== "live" || !v) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector("[role=dialog]")) return;
      e.stopPropagation(); e.preventDefault();
      const s = v.state();
      if (s.walking) v.teleport([s.x, s.y]); else exitRef.current();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [phase, v]);

  useEffect(() => {
    if (phase !== "live" || learned) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const moved = (e: Event) => {
      if (e instanceof KeyboardEvent && !/^(w|a|s|d|q|e|shift|arrow(up|down|left|right))$/i.test(e.key)) return;
      if (e.type === "pointerdown" && !rootRef.current?.contains(e.target as Node)) return;      // W1: a press on any of the walk's own buttons counts as well as looking around
      clearTimeout(t); t = setTimeout(() => setLearned(true), 1200);
    };
    window.addEventListener("keydown", moved); window.addEventListener("pointerdown", moved);
    return () => { clearTimeout(t); window.removeEventListener("keydown", moved); window.removeEventListener("pointerdown", moved); };
  }, [phase, learned]);
  // the panorama, chosen from this layer (the address says ?walk=pano, so a refresh or Back keeps the buyer's choice for this visit)
  const usePhoto = () => { if (onUsePhoto) onUsePhoto(); else { setChose(true); setPhase("fallback"); } };

  if (phase === "fallback") return (
    <>
      {fallback}
      {!chose && auto && <p className="lw-note glass ui-layer" role="status" data-testid="live-walk-unavailable">Live 3D could not start in this browser, so this is the photo walkthrough.</p>}
      {chose && <button type="button" className="lw-enter glass ui-layer" onClick={() => { setChose(false); setStruggling(false); setSlow(false); setProg(0); setV(null); setPhase("loading"); }} data-testid="live-walk-retry" aria-label="Try the live 3D walk again"><span>Try live 3D again</span><i>prototype</i></button>}
    </>
  );
  return (
    <div ref={rootRef} className={`lw${phase === "loading" && wantLift.current && !slow && !stalled ? " is-lift-wait" : ""}${calm ? " is-calm" : ""}${exiting ? " is-exiting" : ""}`} data-testid="live-walk" data-phase={phase} data-calm={calm ? "1" : undefined}>
      <style>{LW_CSS}</style>
      <div ref={box} className="lw-stage" />
      {phase === "lift" && v && (
        <>
          <style>{LIFT_CSS}</style>
          <LiftOverlay v={v} home={home} floor={liftFloors ? liftFloors.floor : floorOfHome(home?.sub)} info={info} stalled={stalled} slow={slow} onPhoto={usePhoto} onRetry={retryLoad} />
        </>
      )}
      {((phase === "loading" && !(wantLift.current && !slow && !stalled)) || leaving) && (
        // a quiet dark backdrop; the home's own walls draw in as the files arrive
        <LiveLoader home={home} info={info} leaving={leaving} slow={slow} stalled={stalled} onPhoto={usePhoto} onRetry={retryLoad} />
      )}
      {phase === "live" && v && (
        <>
          {struggling && (
            <div className="lw-slow glass" role="status" aria-live="polite" data-testid="live-slow">
              <p>Live 3D may not run smoothly on this device.</p>
              <div><button type="button" onClick={() => dismissSlow(true)} data-testid="live-slow-switch">Use the photo walkthrough</button><button type="button" onClick={() => dismissSlow(false)} data-testid="live-slow-keep">Keep live 3D</button></div>
            </div>
          )}
          <div className="lw-mode glass" data-testid="live-mode">
            <button type="button" onClick={() => { const lf = liftFloors, ok = v.lift.start({ floor: lf ? lf.floor : floorOfHome(home?.sub), levels: lf?.levels, title: home?.title, reduced: window.matchMedia("(prefers-reduced-motion: reduce)").matches }); if (ok) { viaLift.current = true; setPhase("lift"); } }} data-testid="live-lift-replay">Replay the lift</button>
            <button type="button" onClick={usePhoto} data-testid="live-use-photo">Photo walkthrough</button>
            <SoundControl />
          </div>
          {helpOpen ? (
            <div className={`lw-hint glass${learned ? "" : " lw-first"}`} role="note" aria-label="Controls" data-testid="live-hint">
              <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or arrows to walk</span>
              <span><kbd>Shift</kbd> faster</span>
              <span>Drag to look</span>
              <span>Click the floor or a room to go there</span>
              <span><kbd>Q</kbd><kbd>E</kbd> turn</span>
              <span><kbd>E</kbd> opens the door in front</span>
              <span><kbd>Esc</kbd> stop, again to leave</span>
            </div>
          ) : (
            <button type="button" className="lw-help lw-controls glass" onClick={() => { setReopened(true); setHelpOpen(true); }} aria-expanded="false" aria-label="Show the walking controls" data-testid="live-help"><i aria-hidden="true">?</i>Controls</button>
          )}
          {here && LABEL[here] && (
            <div className="lw-where glass" data-testid="live-where" aria-live="polite">
              <b>{LABEL[cur ?? here]}</b>{SIZE[here] && <i>{fmtSize(SIZE[here])}</i>}
              {pose && <span className="lw-face" data-testid="live-facing">Facing {wind(trueBearing(pose.yaw))}</span>}
              <button type="button" onClick={() => v.walkTo(next)} data-testid="live-next">Next: {LABEL[next]}</button>
            </div>
          )}
          {here === "S6" && onOutlook && (
            <button type="button" className="lw-look glass" onClick={onOutlook} data-testid="live-look-out">View from this home <span aria-hidden="true">→</span></button>
          )}
          {plan && pose && (
            <svg className="lw-map glass" viewBox={plan.vb.join(" ")} role="group" aria-label="Plan: you are the dot, the wedge is where you face. Choose a room to walk there." data-testid="live-map">
              {plan.polys.map((d, i) => <polygon key={i} points={d} />)}
              <g className="lw-north" transform={`translate(${plan.vb[0] + 1.1} ${plan.vb[1] + 1.5}) rotate(${-NORTH_OFFSET_DEG})`} pointerEvents="none" aria-hidden="true"><path d="M0 -0.9 L0.32 0.5 L0 0.25 L-0.32 0.5 Z" /><text y="-1.15" textAnchor="middle" fontSize="0.7">N</text></g>
              {MAP_ROOMS.map(([rid, node, label, fs]) => {
                const r = v.nav.rooms.find((q) => q.id === rid);
                if (!r) return null;
                const [x0, y0, x1, y1] = r.rect;
                return (
                  <g key={rid} className={`lw-mroom${here === node ? " is-here" : ""}`} {...(label ? { role: "button", tabIndex: 0, "aria-label": `${LABEL[node]}: walk there` } : { "aria-hidden": true })} data-testid={`live-map-${node}`}
                    onClick={() => v.walkTo(node)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); v.walkTo(node); } }}>
                    <rect x={x0} y={-y1} width={x1 - x0} height={y1 - y0} rx={0.18} />
                    {label && <text x={(x0 + x1) / 2} y={-(y0 + y1) / 2 + fs * 0.35} textAnchor="middle" fontSize={fs}>{label}</text>}
                  </g>
                );
              })}
              <g transform={`translate(${pose.x} ${-pose.y}) rotate(${pose.yaw})`} pointerEvents="none"><path d="M0 0 L-0.9 -1.7 A1.9 1.9 0 0 1 0.9 -1.7 Z" className="lw-cone" /><circle r="0.3" className="lw-dot" /></g>
            </svg>
          )}
          {/* W1 (audit D-9): the press is answered at once ("Opening the door...") while the leaf starts to swing; if it does not move within 300 ms a short toast says why */}
          {door && <button type="button" className="lw-door glass" onClick={() => { v.useDoor(door.id); }} data-testid="live-door">{door.id === "lift_door" ? <>Take the lift back to the building <i>E</i></> : door.held ? <>Step back, the {door.label.toLowerCase()} swings toward you</> : doorFb && doorFb.id === door.id && (doorFb.kind === "opening" || doorFb.kind === "closing") ? <>{doorFb.kind === "opening" ? "Opening" : "Closing"} the {door.label.toLowerCase()}&hellip;</> : <>{door.open ? "Close" : "Open"} the {door.label.toLowerCase()} <i>E</i></>}</button>}
          {doorFb && (doorFb.kind === "far" || doorFb.kind === "held" || doorFb.kind === "stuck" || doorFb.kind === "aside" || doorFb.kind === "nodoor") && (
            <p className="lw-toast glass" role="status" aria-live="polite" data-testid="live-door-toast">{doorFb.kind === "far" ? `Move closer to the ${doorFb.label.toLowerCase()}` : doorFb.kind === "aside" ? `Step aside, the ${doorFb.label.toLowerCase()} would close on you` : doorFb.kind === "nodoor" ? "This door doesn\u2019t open" : doorFb.kind === "held" ? `Step back, the ${doorFb.label.toLowerCase()} swings toward you` : `The ${doorFb.label.toLowerCase()} did not move. Step back a little and try again.`}</p>
          )}
          {(light === "failed" || lightBusy) && (
            <div className="lw-soft glass" role="status" aria-live="polite" data-testid="live-soft-light">
              <p>Soft lighting for now. The finer light could not be loaded, so the walls may look a little blocky.</p>
              <button type="button" disabled={lightBusy} onClick={() => { setLightBusy(true); void v.retryLightmap().then((ok) => { setLightBusy(false); if (ok) setLight("final"); }); }} data-testid="live-soft-retry">{lightBusy ? "Trying again\u2026" : "Try again"}</button>
            </div>
          )}
          <div className="lw-rooms glass" role="group" aria-label="Rooms">
            {ORDER.map((id) => (
              <button key={id} type="button" onClick={() => v.walkTo(id)} aria-current={cur === id ? "true" : undefined} data-testid={`live-go-${id}`}>{LABEL[id]}</button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
