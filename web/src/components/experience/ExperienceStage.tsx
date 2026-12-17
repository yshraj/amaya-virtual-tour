"use client";

/*
 * The stage of the experience (P7-A1: split out of Experience.tsx). The JSX is moved verbatim; the closure variables it used become props.
 * ExperienceStage: the still or location map, the camera clips and the opening mark.
 * ExperienceOverlays: the plan rise and sheet, the walkthrough, the outlook and the story.
 */
import { useEffect, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { Wordmark } from "@/components/brand/Wordmark";
import RegisteredStill, { type DatumSpec, type LeaderSpec, type SlotStyle, type StillTarget, type TowerLabel } from "@/components/hero/RegisteredStill";
import OrbitTurn, { type Rect } from "@/components/hero/OrbitTurn";
import { LOCATION, type Dir } from "@/lib/hero/orbit";
import LocationMap from "@/components/location/LocationLoader";
import AerialView, { type AerialData } from "@/components/location/AerialView";
import type { LocationData } from "@/lib/data/location";
import type { AmayaData, HeroSidecar, Shot } from "@/lib/data/useAmaya";
import type { Crop, IdMask } from "@/lib/hero/idMask";
import { homePlate, tourFor } from "@/lib/data/rules";
import { prefetchLiveWalk } from "@/lib/live3d/prefetch";
import { replaceSelection, type Selection, type TowerId, type ViewMode } from "@/lib/state/store";
import Story from "@/components/story/Story";
import PlanSheet from "@/components/plan/PlanSheet";
import PlanRise from "@/components/plan/PlanRise";
import OutlookSheet from "@/components/outlook/OutlookSheet";
import TourView from "@/components/tour/TourView";
import Tour2View from "@/components/tour2/Tour2View";
import { tourEngine } from "@/lib/tour2/flags";
import { tourExit } from "@/components/experience/navigation";
import LiveWalk from "@/components/live/LiveWalk";
import { liveWalkOffered, liveWalkWanted } from "@/lib/live3d/support";
import { walkEnabled } from "@/lib/walk/walkDefault";
import type { useMoveEngine } from "@/lib/hero/moveEngine";
import type { useOverlayIntents } from "@/components/experience/useOverlayIntents";
import type { useOpening } from "@/components/experience/useOpening";
import type { useSelection } from "@/components/experience/useSelection";
import type { useViewport } from "@/lib/hero/assets";
import type { selectionFocus } from "@/lib/hero/idMask";

type Eng = ReturnType<typeof useMoveEngine>;
type Ov = ReturnType<typeof useOverlayIntents>;
type Arrive = ReturnType<typeof useOpening>;
type Sel = ReturnType<typeof useSelection>;

export interface StageProps {
  phone: boolean; panelW: number; panelH: number; mode: ViewMode; secondary: boolean;
  loc: LocationData | null; place: string | null; placeCat: string; setPlace: (id: string | null) => void;
  locView: "map" | "aerial"; setLocView: (v: "map" | "aerial") => void; aerial: AerialData | null;
  eng: Pick<Eng, "handover" | "leaving" | "setMapReady" | "moves" | "ctl" | "onShown" | "onEnded" | "onLanded" | "onDone" | "onFail">;
  mapReady: boolean; onMapLeft: () => void; facing?: { bearing: number; label: string } | null;
  readyCam: string | null; setView: (v: ViewMode) => void;
  shown: { sidecar: HeroSidecar; mask: IdMask } | null; styleKey: string;
  styleOf: (slot: number) => SlotStyle; outlineOf: (slot: number) => number;
  setHover: Dispatch<SetStateAction<{ t: StillTarget; x: number; y: number } | null>>;
  onPick: (t: StillTarget | null) => void; onReady: (cam: string) => void;
  stillRect: MutableRefObject<(Rect & { vw: number; vh: number }) | null>;
  focusNow: (m: IdMask, base: Crop, target: Shot | undefined) => ReturnType<typeof selectionFocus> | null;
  shotObj: Shot | undefined; shot: string | null; tower: TowerId | null; floor: number | null;
  onSwipe: ((d: Dir) => void) | undefined; datum: DatumSpec | null; leader: LeaderSpec | null; towerLabels: TowerLabel[] | null; labelKey: string;
  stillLight: string | null; data: AmayaData | null;
  live: { src: string; rect: Rect; shot: string } | null; setLive: (v: null) => void; playLive: () => void;
  reduceMotion: boolean; opening: Arrive["opening"]; arrival: Arrive["arrival"]; arrive: Arrive; arriveRect: Rect | null;
}

export default function ExperienceStage(p: StageProps) {
  const { phone, panelW, panelH, mode, secondary, facing, loc, place, placeCat, setPlace, locView, setLocView, aerial, eng, mapReady, onMapLeft,
    readyCam, setView, shown, styleKey, styleOf, outlineOf, setHover, onPick, onReady, stillRect, focusNow, shotObj, shot, tower, floor,
    onSwipe, datum, leader, towerLabels, labelKey, stillLight, data, live, setLive, playLive, reduceMotion, opening, arrival, arrive, arriveRect } = p;
  const { handover, leaving, setMapReady, moves, ctl, onShown, onEnded, onLanded, onDone, onFail } = eng;
  return (
    <>
      {/* In Location the map stays mounted under the aerial view, so switching between them never shows an empty frame. */}
      {mode === "location" ? (loc ? <>
        <LocationMap data={loc} selected={place} category={placeCat} onSelect={setPlace} insetLeft={phone ? 0 : panelW + 24} insetBottom={phone ? panelH : 0}
          handover={handover} leave={leaving} onReady={() => setMapReady(true)} onLeft={onMapLeft} facing={facing} />
        {locView === "aerial" && aerial && (
          <AerialView data={aerial} loc={loc} category={placeCat} onPlace={(id) => { setPlace(id); setLocView("map"); }} insetLeft={phone ? 0 : panelW + 24} insetBottom={phone ? panelH : 0} />
        )}
      </> : <div className="locmap"><div className="explore-msg">Loading the map…</div></div>) : shown ? (
        <RegisteredStill sidecar={shown.sidecar} mask={shown.mask} styleKey={styleKey} styleOf={styleOf} outlineOf={outlineOf}
          onHover={(t, at) => setHover(t && at ? { t, ...at } : null)} onPick={onPick} onReady={onReady}
          insetBottom={phone && secondary ? panelH : 0} interactive={!secondary} rectRef={stillRect}
          focusFor={(b) => (shown.mask ? focusNow(shown.mask, b, shotObj) : null)} focusKey={`${tower}|${floor}|${phone}|${shotObj?.role}|${shown.sidecar.camera}`}
          onSwipe={onSwipe}
          datum={datum} datumKey={`${shown.sidecar.camera}|${tower}|${floor}|${phone}|${panelW}x${panelH}`} leader={leader} labels={towerLabels} labelKey={labelKey}
          light={stillLight}
          alt={`Artist's impression of AMAYA: ${data?.shots.find((s) => s.id === shown.sidecar.camera)?.label ?? shown.sidecar.camera}`} />
      ) : <div className="still still-loading" />}
      {moves.map((t) => (
        <OrbitTurn key={t.id} src={t.src} from={t.from} to={t.to} rate={t.rate} entry={t.entry} startAt={t.startAt} hold={t.hold} control={t.live ? undefined : ctl}
          drive={t.drive} L={t.L} armed={t.armed} clip={t.url}
          className={t.target === LOCATION || t.origin === LOCATION ? "is-loc" : undefined}
          ready={t.live || (t.target === LOCATION ? mapReady : mode === "hero" && readyCam === t.target && shown?.sidecar.camera === t.target)}
          onStart={t.entry === "fade" ? () => setView("hero") : undefined}
          onShown={() => onShown(t)} onEnded={() => onEnded(t)} onLanded={() => onLanded(t)} onDone={() => onDone(t)} onFail={() => onFail(t)} />
      ))}
      {mode === "hero" && live && live.shot === shot && (
        <OrbitTurn key={live.src} src={live.src} from={live.rect} to={live.rect} ready onDone={() => setLive(null)} onFail={() => setLive(null)} />
      )}
      {mode === "hero" && shotObj?.live && !live && !reduceMotion && (
        <button className="live-again ui-layer" onClick={playLive}>Play the scene again</button>
      )}
      {opening !== "done" && arrival === "full" && arrive.poster && (
        // The first paint is the film's own clean frame (never the cloud, and never a dark card): it holds until the film is on screen.
        <OpeningPoster src={arrive.poster} rect={arriveRect} />
      )}
      {opening !== "done" && (
        <div className="opening-mark" aria-hidden="true">
          <Wordmark className="opening-wordmark" title="AMAYA" />
          {arrival === "full" && <i className="opening-line" style={{ "--p": arrive.progress } as React.CSSProperties} />}
        </div>
      )}
      {opening !== "done" && (
        <button type="button" className="opening-skip" onClick={arrive.skip}>Skip intro</button>
      )}
      {arrive.clipLive && arrival === "full" && arrive.clip && arriveRect && (
        <OrbitTurn key="arrive" className="is-arrive" src={arrive.clip} from={arriveRect} to={arriveRect} ready entry="fade" rate={1} startAt={arrive.start}
          onShown={arrive.onClipShown} onLanded={arrive.onClipLanded} onDone={arrive.onClipDone} onFail={arrive.onClipFail} />
      )}
    </>
  );
}

export interface OverlayProps {
  planGo: Ov["planGo"]; setPlanGo: Ov["setPlanGo"]; closeSc: Ov["closeSc"]; planEnter: Ov["planEnter"]; setPlanEnter: Ov["setPlanEnter"];
  storySimplex: Ov["storySimplex"]; storyDuplex: Ov["storyDuplex"]; storyOrigin: Ov["storyOrigin"]; closeStory: Ov["closeStory"];
  unit: Sel["unit"]; idx: NonNullable<AmayaData["idx"]> | null; data: AmayaData | null; phone: boolean; floor: number | null; tower: TowerId | null;
  overlay: string | null; search: string; sel: Pick<Selection, "room">; vp: ReturnType<typeof useViewport>;
  set: (p: Partial<Selection>) => void; back: () => void; setDialog: (d: "enquire") => void;
  /** P7-E1: the bridge holds the walkthrough hidden until its dissolve (undefined = no bridge). */
  bridging?: boolean; onBridgeReady?: (ready: boolean) => void;
  /** Owner decision U-1: choosing "Walk in 3D (prototype)" (sets ?walk=live; the panorama walkthrough is the default). */
  onEnterLive?: () => void;
  /** The slow-device message: the buyer chose the photo walkthrough (writes ?walk=pano, replacing the entry). */
  onUsePhoto?: () => void;
  /** Sprint 3: the view page can open the Neighbourhood map (the same move as the Views menu). */
  onLocation?: () => void;
}

export function ExperienceOverlays(p: OverlayProps) {
  const { planGo, setPlanGo, closeSc, planEnter, setPlanEnter, storySimplex, storyDuplex, storyOrigin, closeStory, unit, idx, data, phone,
    floor, tower, overlay, search, sel, vp, set, back, setDialog, bridging, onBridgeReady, onEnterLive, onUsePhoto } = p;
  // Sprint 1 (A): while a buyer reads the plan of a simplex home on a desktop-class device, start fetching the live model they are most likely to open next
  const warmLive = overlay === "plan" && !!unit && tourFor(unit) === "simplex" && liveWalkWanted("simplex", search);
  useEffect(() => { if (warmLive) prefetchLiveWalk(); }, [warmLive]);
  return (
    <>
      {planGo && planGo.stage !== "rise" && planGo.rect && planGo.top && planGo.topSrc && unit && idx && (
        <PlanRise idx={idx} u={unit} level={planGo.level} top={planGo.top} topSrc={planGo.topSrc} topRect={planGo.rect}
          close={closeSc && closeSc.camera === planGo.closeId ? closeSc : null} closeSrc={closeSc && closeSc.camera === planGo.closeId && data?.shots.find((x) => x.id === planGo.closeId)?.beauty !== "missing" ? `/${closeSc.image.hero}` : null}
          insetRight={phone ? 0 : 380}
          onPlate={(h) => { setPlanEnter(h); set({ view: "plan" }); setPlanGo((g) => (g ? { ...g, stage: "sheet" } : g)); }} />
      )}
      {overlay === "plan" && unit && idx && (
        <PlanSheet idx={idx} u={unit} level={floor !== null && unit.levels.includes(floor) ? floor : unit.primaryLevel}
          onLevel={(l) => replaceSelection({ floor: l })} onClose={back} onEnquire={() => setDialog("enquire")} onOutlook={() => set({ view: "outlook" })}
          onTour={tourFor(unit) ? () => set({ view: "tour" }) : undefined}
          enterFrom={planEnter} onEntered={() => { setPlanEnter(null); setPlanGo(null); }} />
      )}
      {overlay === "tour" && unit && (() => {
        const kind = tourFor(unit)!;
        // One exit for both walkthroughs (fix phase): it returns to where the buyer entered from, and its label says where that is.
        const ex = tourExit();
        const exit = back;   // the app's one Back: the browser's Back when the entry before is the parent, so exiting never adds an entry
        const classic = tourEngine(kind, search) === "v2"
          ? <Tour2View u={unit} room={sel.room} onRoom={(r) => replaceSelection({ room: r })} onClose={exit} exitLabel={ex.label} bridging={bridging} onReady={onBridgeReady} walk={walkEnabled(search)} />
          : <TourView tour={kind} u={unit} room={sel.room} onRoom={(r) => replaceSelection({ room: r })} onClose={exit} exitLabel={ex.label.replace("‹ ", "")} />;
        // Owner decision U-1 (2026-12-05): the panorama walkthrough is the default. The live 3D walk is a prototype the buyer chooses ("Walk in 3D"),
        // and any failure keeps the walkthrough that was here before.
        if (liveWalkWanted(kind, search)) {
          return <LiveWalk key={unit.id} home={homePlate(unit)} onUsePhoto={onUsePhoto} onOutlook={tower && floor !== null ? () => set({ view: "outlook" }) : undefined} room={sel.room} onRoom={(r) => replaceSelection({ room: r })} onReady={onBridgeReady} fallback={classic} exitLabel={ex.label} onExit={exit} liftFloors={{ floor: unit.levels.length === 1 ? unit.levels[0]! : null, levels: idx ? idx.floorsOf(unit.tower).map((f) => f.level) : [] }} />;
        }
        return (
          <>
            {classic}
            {onEnterLive && liveWalkOffered(kind, search) && (
              <button type="button" className="lw-enter glass ui-layer" onClick={onEnterLive} data-testid="live-walk-enter" aria-label="Walk in 3D, a prototype">
                <span>Walk in 3D</span><i>prototype</i>
              </button>
            )}
          </>
        );
      })()}
      {overlay === "outlook" && tower && floor !== null && (
        <OutlookSheet u={unit} floor={floor} tower={tower} onClose={back} onEnquire={() => setDialog("enquire")} onLocation={p.onLocation} />
      )}
      {overlay === "story" && (
        // Polish pass 2: the story takes keyboard focus when it opens (tabIndex -1, no scroll), so PageDown, Space and the arrows read it at once
        <div className="story-scroll ui-layer" role="region" aria-label="The project story" tabIndex={-1} ref={(el) => { if (el && !el.dataset.focused) { el.dataset.focused = "1"; el.focus({ preventScroll: true }); } }}>
          <Story credits={data?.credits ?? null} tod={data?.shots.find((x) => x.id === "H1d")?.tod ?? []} plans={{ simplex: storySimplex, duplex: storyDuplex }} portrait={vp?.orientation === "portrait"}
            onBack={closeStory} onHome={(q) => { const p = new URLSearchParams(q); storyOrigin.current = null;
              set({ view: (p.get("view") as Selection["view"]) ?? null, tower: p.get("tower") as TowerId, floor: Number(p.get("floor")), unit: p.get("unit") }); }} />
        </div>
      )}
    </>
  );
}

/** Polish D10: the poster frame fades in once it is decoded (it used to pop in over the dark page as the image arrived). */
function OpeningPoster({ src, rect }: { src: string; rect: Rect | null }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    const img = new Image();
    img.src = src;
    const done = () => { if (live) setReady(true); };
    (img.decode ? img.decode() : Promise.reject()).then(done, () => { img.onload = done; img.onerror = done; if (img.complete) done(); });
    return () => { live = false; };
  }, [src]);
  return (
    <div className={`opening-poster${ready ? " is-in" : ""}`} aria-hidden="true" style={{ backgroundImage: `url(${src})`,
      ...(rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : null) }} />
  );
}
