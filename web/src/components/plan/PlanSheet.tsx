"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PlanHandover } from "@/components/plan/PlanRise";
import { mirrorFor } from "@/components/plan/PlanDrawing";
import PlanDrawing, { fmtSize, planKeyFor, usePlan } from "@/components/plan/PlanDrawing";
import PlanView from "@/components/plan/PlanView";
import CompareTypes from "@/components/plan/CompareTypes";
import { compassWords, tourPending, typeLabel } from "@/lib/data/rules";
import { FACING, wind } from "@/lib/data/bearing";
import { SUN_BY_CORNER } from "@/lib/data/homeFacts";
import { SUN_PRESETS, sunForPreset, type SunKey } from "@/lib/data/sun";
import type { AmayaIndex, UnitInfo } from "@/lib/data/register";
import { useSelectionStore } from "@/lib/state/store";
import { parentLabel } from "@/components/experience/navigation";
import { COMPARE_BUTTON, OUTLOOK_BUTTON, roomsSummary, STEP_INSIDE } from "@/components/experience/text";

/*
 * The plan sheet (view=plan, docs/amaya-next-phase/04 §4.3 "Plan sheet", 07): the chosen home's plan, north up, with the true-north
 * arrow, the highway side marked, room names and sizes as printed, and a key of the floor plate with the home in brass.
 */

export default function PlanSheet({ idx, u, level, onLevel, onClose, onOutlook, onTour, enterFrom, onEntered, leaving }: {
  idx: AmayaIndex; u: UnitInfo; level: number; onLevel: (l: number) => void; onClose: () => void; onEnquire?: () => void; onOutlook?: () => void; onTour?: () => void;
  /** Where the home is on screen at the end of the plan transition (N3): the drawing grows out of exactly that outline. */
  enterFrom?: PlanHandover | null; onEntered?: () => void; leaving?: boolean;
}) {
  const key = planKeyFor(u, level);
  const plan = usePlan(key);
  const corner = u.corners[0] ?? "SE";
  const [sunKey, setSunKey] = useState<SunKey | null>(null);       // W5: the sun-direction illustration (off until asked)
  const sun = sunKey ? sunForPreset(sunKey) : null;
  const mirrored = corner !== "SE";
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => { head.current?.focus({ preventScroll: true }); }, [u.id]);
  // The hand-over (FLIP): start the drawing on the projected outline (same centre, scale and turn), then ease it into place.
  const drawing = useRef<HTMLDivElement>(null);
  // latched at mount: the entrance style must not change when the hand-over ends (a restarted fade would flash the view below)
  const [flip] = useState(!!enterFrom);
  const [compare, setCompare] = useState(false);
  // Audit AUD-02: Esc in "Compare home types" closes the comparison only (the on-screen button says "Back to this plan"). The global Esc (Back one
  // stage) used to run as well and left the plan altogether. Capture phase + stopPropagation keeps that handler from seeing this key.
  useEffect(() => {
    if (!compare) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); setCompare(false); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [compare]);
  const entered = useRef(false);
  useLayoutEffect(() => {
    if (!enterFrom || !plan || entered.current) return;
    const svg = drawing.current?.querySelector<SVGSVGElement>("svg.ps-plan");
    const m = svg?.getScreenCTM();
    if (!svg || !m) { entered.current = true; onEntered?.(); return; }
    entered.current = true;
    const { sx, sy } = mirrorFor(corner);
    const fp = plan.footprint;
    const cx = fp.reduce((a, q) => a + q[0], 0) / fp.length, cy = fp.reduce((a, q) => a + q[1], 0) / fp.length;
    const pt = svg.createSVGPoint(); pt.x = sx * cx; pt.y = -sy * cy;
    const c = pt.matrixTransform(m), r = svg.getBoundingClientRect();
    const k = enterFrom.pxPerM / m.a;
    svg.style.transformOrigin = `${c.x - r.left}px ${c.y - r.top}px`;
    const a = svg.animate([
      { transform: `translate(${enterFrom.cx - c.x}px, ${enterFrom.cy - c.y}px) rotate(${enterFrom.rotDeg}deg) scale(${k})` },
      { transform: "none" },
    ], { duration: 800, easing: "cubic-bezier(0.45, 0, 0.2, 1)", fill: "both" });
    a.finished.then(() => onEntered?.()).catch(() => onEntered?.());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enterFrom, plan]);
  // WP-U2 (G-1): "Step inside" opens the walkthrough in the living room; a room label on the drawing opens that room (the store's room key).
  const entryRoom = u.type === "DUPLEX" ? "d2" : "s2";
  const enterRoom = (node: string) => useSelectionStore.getState().setSelection({ view: "tour", room: node });
  const levelName = u.levels.length > 1 ? (level === u.levels[0] ? "lower level" : "upper level") : null;
  const title = `${u.id}, ${typeLabel(u)}${levelName ? `, ${levelName}` : ""}: plan`;
  return (
    <section className={`plansheet${flip ? " is-entering" : ""}${leaving ? " is-leaving" : ""}`} role="region" aria-label={`Plan of ${u.id}`} data-testid="plansheet" data-plan={key ?? "none"}>
      <aside className="ps-side">
        {/* WP-U2 (ux/02 §1.5, §2.6): one Back, first in the sheet, named for its parent (the home of this unit) */}
        <button className="ps-back" onClick={onClose} data-testid="plan-back"><span aria-hidden="true">‹ </span>{parentLabel.plan(u.id)}</button>
        <p className="ps-crumb">Tower {u.tower}, floor {u.levels.join("–")}</p>
        <h2 className="ps-title" tabIndex={-1} ref={head}>{u.id}</h2>
        <p className="ps-sub">{typeLabel(u)}{u.levels.length > 1 ? ` on ${u.levels.length} levels` : ""}, {u.corners.map((c) => compassWords(c)).join(" and ")} corner</p>
        {u.levels.length > 1 && (
          <div className="seg" role="group" aria-label="Level shown">
            {u.levels.map((l, i) => (
              <button key={l} className={`seg-btn${l === level ? " is-on" : ""}`} aria-pressed={l === level} onClick={() => onLevel(l)}>
                {i === 0 ? "Lower" : "Upper"} level, floor {l}
              </button>
            ))}
          </div>
        )}
        {/* WP-U2 (ux/02 §2.6): the primary row and the secondary row sit above the fold, before the facts and the room list */}
        <div className="ps-actions ps-primary">
          {onTour && <button className="btn" onClick={() => enterRoom(entryRoom)}>{STEP_INSIDE}</button>}
          {!onTour && tourPending(u) && <p className="ps-pending" data-testid="tour-pending">The walkthrough for this home is being prepared.</p>}
          {/* Enquire is in the header on every screen and carries this home; it is not repeated here. */}
        </div>
        <div className="ps-actions ps-secondary">
          <button className="btn btn-ghost" aria-pressed={compare} onClick={() => setCompare((c) => !c)}>{COMPARE_BUTTON}</button>
          {onOutlook && <button className="btn btn-ghost" onClick={onOutlook}>{OUTLOOK_BUTTON}</button>}
        </div>
        <p className="ps-facing">Faces {FACING[corner] ?? compassWords(corner)}.</p>
        {SUN_BY_CORNER[corner] && <p className="ps-sun">{SUN_BY_CORNER[corner]}</p>}
        {plan && (
          <div className="ps-sunctl" data-testid="plan-sunctl">
            <p className="ps-sunctl-h">Sun direction through the day</p>
            <div className="seg" role="group" aria-label="Time of day for the sun direction">
              {SUN_PRESETS.map((p) => <button key={p.key} className={`seg-btn${sunKey === p.key ? " is-on" : ""}`} aria-pressed={sunKey === p.key} onClick={() => setSunKey((k) => (k === p.key ? null : p.key))}>{p.label}</button>)}
            </div>
            {sunKey && <p className="ps-sunnote" aria-live="polite" data-testid="plan-sunnote">{sun ? `${SUN_PRESETS.find((p) => p.key === sunKey)!.label}: the sun is towards the ${wind(sun.bearing)}, ${sun.alt < 3 ? "at the horizon" : `about ${sun.alt}° above the horizon`}.` : "The sun is below the horizon."}</p>}
            <p className="ps-sunfoot">An illustration of direction around the equinox at 23° N, not a daylight study. Windows, shading, neighbouring buildings and the season are not modelled.</p>
          </div>
        )}
        {plan && (
          <details className="ps-rooms-d">
            <summary>{roomsSummary(plan.rooms.filter((r) => r.size).length)}</summary>
            <ul className="ps-rooms" aria-label="Rooms and sizes as printed on the official plan">
              {plan.rooms.filter((r) => r.size).map((r, i) => <li key={i}><span>{r.name}</span><span>{fmtSize(r.size)}</span></li>)}
            </ul>
          </details>
        )}
        <figure className="ps-key">
          <PlanView idx={idx} tower={u.tower} level={level} selected={u.id} />
        </figure>
        <p className="ps-note">
          {plan ? plan.note : "No plan sheet for this home type; the floor plate shows its outline."}
          {plan && mirrored && ` Drawn from the official south-east sheet, mirrored for the ${compassWords(corner)} corner (the four corner homes are mirror images).`}
        </p>
      </aside>
      {compare && <div className="ps-drawing is-compare"><CompareTypes current={u.type === "DUPLEX" ? "duplex" : u.type === "SKYVILLA" ? "skyvilla" : "simplex"} onClose={() => setCompare(false)} /></div>}
      <div className="ps-drawing" ref={drawing} hidden={compare}>
        {plan ? (
          <PlanDrawing plan={plan} corner={corner} labels title={title} className="ps-plan" onRoom={onTour ? enterRoom : undefined} sunHeading={sun ? sun.planHeading : null} />
        ) : key ? <p className="ps-wait">Loading the plan…</p> : (
          <div className="ps-noplan"><PlanView idx={idx} tower={u.tower} level={level} selected={u.id} /></div>
        )}
        <div className="ps-north" aria-hidden="true">
          <svg viewBox="-14 -20 28 40" width="28" height="40"><g transform="rotate(-13.64)"><line x1="0" y1="12" x2="0" y2="-12" /><path d="M0,-15 l-4.5,8 h9z" /></g><text x="0" y="19" textAnchor="middle">N</text></svg>
        </div>
        <div className="ps-east" aria-hidden="true">SG Highway side (east)</div>
      </div>
    </section>
  );
}

