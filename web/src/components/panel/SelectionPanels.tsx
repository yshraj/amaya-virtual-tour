"use client";

import { useEffect, useRef, useState } from "react";
import PlanView, { homeName } from "@/components/plan/PlanView";
import { planKeyFor } from "@/components/plan/PlanDrawing";
import { floorRailEdges } from "@/components/panel/floorRail";
import { homeActions, type HomeAction } from "@/lib/data/homeActions";
import { mediaFor, preparingLine, type TypeMedia } from "@/lib/data/mediaByType";
import { FACING } from "@/lib/data/bearing";
import { compassWords, isSelectable, levelsLabel, provenanceLabel, selectionDetail, selectionNote, typeLabel, unitTitle } from "@/lib/data/rules";
import { AddToCompare, CompareTray } from "@/components/compare/CompareHomes";
import type { AmayaIndex, UnitInfo } from "@/lib/data/register";
import type { TowerId } from "@/lib/state/store";
import { cap, DIMMED_LEGEND_SHORT, HOME_BEING_CONFIRMED, homeCount, levelTag, NO_CONFIRMED_SUFFIX } from "@/components/experience/text";

/* The panel's three selection steps (overview, tower with its floors, one home). The "where you are" crumbs live in the context bar
 * (Controls.tsx); Crumbs is kept for reuse. */

export function Crumbs({ tower, floor, unit, onTower, onFloor }: { tower: TowerId | null; floor: number | null; unit: UnitInfo | null; onTower: (t: TowerId | null) => void; onFloor: (l: number | null) => void }) {
  return (
    <nav className="crumbs" aria-label="Where you are">
      <button onClick={() => onTower(null)} disabled={!tower}>AMAYA</button>
      {tower && <><span aria-hidden="true">›</span><button onClick={() => onFloor(null)} disabled={floor === null && !unit}>Tower {tower}</button></>}
      {tower && floor !== null && <><span aria-hidden="true">›</span><button onClick={() => onFloor(floor)} disabled={!unit}>Floor {floor}</button></>}
      {unit && <><span aria-hidden="true">›</span><span aria-current="page">{homeName(unit)}</span></>}
    </nav>
  );
}

export function Overview({ idx, onTower, onHover }: { idx: AmayaIndex; onTower: (t: TowerId) => void; onHover: (t: string | null) => void }) {
  return (
    <div className="panel-body">
      <h1 className="title" tabIndex={-1}>Three towers, one address</h1>
      <p className="lede">{idx.counts.total} homes in three towers, counted from the official plans. Choose a tower.</p>
      <ul className="towers">
        {idx.towers.map((t) => {
          const n = idx.units.filter((u) => u.tower === t.id).length;
          return (
            <li key={t.id}>
              <button className="tower-btn" onClick={() => onTower(t.id)} onMouseEnter={() => onHover(t.id)} onMouseLeave={() => onHover(null)} onFocus={() => onHover(t.id)} onBlur={() => onHover(null)}>
                <span className="tower-name">Tower {t.id}</span>
                <span className="tower-meta">{t.levels.length} floors · {n} homes</span>
              </button>
            </li>
          );
        })}
      </ul>
      <CompareTray idx={idx} />
    </div>
  );
}

/** A floor whose homes are all unconfirmed (ux/02 §2.3). Computed from the register, never from a list of floor numbers. */
export function floorDimmed(idx: AmayaIndex, ids: string[]): boolean {
  return ids.length > 0 && !ids.some((id) => { const u = idx.unitById.get(id); return !!u && isSelectable(u); });
}

export function TowerView({ idx, tower, floor, onFloor, onHoverFloor, onHome, lockNote, recent }: { idx: AmayaIndex; tower: TowerId; floor: number | null; onFloor: (l: number) => void; onHoverFloor: (l: number | null) => void; onHome: (u: UnitInfo) => void; lockNote: string | null; recent?: string | null }) {
  const floors = [...idx.floorsOf(tower)].reverse();
  const grid = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const [edges, setEdges] = useState({ start: false, end: false });
  // Phone floor rail: keep the chosen floor in view, and say when floors are hidden past either edge (fades and the scroll cue).
  const readEdges = () => { const g = grid.current; if (g) setEdges(floorRailEdges(g.scrollLeft, g.scrollWidth, g.clientWidth)); };
  useEffect(() => { grid.current?.querySelector(".floor-cell.is-on")?.scrollIntoView({ inline: "center", block: "nearest" }); readEdges(); }, [floor]);
  useEffect(() => { readEdges(); window.addEventListener("resize", readEdges); return () => window.removeEventListener("resize", readEdges); }, [tower]);
  // If the homes overflow the panel, show the "More homes" affordance while there is more below.
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const check = () => setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
    check();
    el.addEventListener("scroll", check, { passive: true });
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => { el.removeEventListener("scroll", check); ro.disconnect(); };
  }, [floor, tower]);
  const homes = floor !== null ? (idx.floor(tower, floor)?.unitIds ?? []).map((id) => idx.unitById.get(id)!).filter(Boolean) : [];
  const anyDimmed = floors.some((f) => floorDimmed(idx, f.unitIds));
  return (
    <div className="panel-body" ref={body}>
      <h1 className="title sr-only" tabIndex={-1}>Tower {tower}</h1>
      <p className="lede sr-only">{floor === null ? "Choose a floor." : `Floor ${floor} · choose a home.`}</p>
      <div ref={grid} className="floor-grid" role="group" aria-label={`Floors of tower ${tower}`} data-more-start={edges.start || undefined} data-more-end={edges.end || undefined} onScroll={readEdges}>
        {floors.map((f) => {
          const tag = levelTag(f.levelType);
          const dim = floorDimmed(idx, f.unitIds);
          const label = [tag, dim ? NO_CONFIRMED_SUFFIX : ""].filter(Boolean).join(", ");
          return (
            <button key={f.level} className={`floor-cell${f.level === floor ? " is-on" : ""}${tag ? " has-tag" : ""}${dim ? " is-unavailable" : ""}`} aria-pressed={f.level === floor}
              aria-disabled={dim || undefined} aria-label={`Floor ${f.level}${label ? `, ${label}` : ""}`} title={label || undefined}
              onClick={() => onFloor(f.level)} onMouseEnter={() => onHoverFloor(f.level)} onMouseLeave={() => onHoverFloor(null)} onFocus={() => onHoverFloor(f.level)} onBlur={() => onHoverFloor(null)}>
              {f.level}
            </button>
          );
        })}
      </div>
      <p className="legend"><span><span className="dot" /> Duplex or Sky Villa</span>{anyDimmed && <span><s className="legend-strike">12</s> {DIMMED_LEGEND_SHORT}</span>}</p>
      <CompareTray idx={idx} />
      {floor !== null && (
        <>
          <p className="count sr-only" data-testid="home-count">{homeCount(floor, homes.length)}</p>
          <ul className="homes" key={floor}>
            {homes.map((u) => {
              const ok = isSelectable(u);
              return (
                <li key={u.id}>
                  <button className={`home-btn${ok ? "" : " is-locked"}${recent === u.id ? " is-recent" : ""}`} onClick={() => onHome(u)} aria-disabled={ok ? undefined : true}>
                    <span className="home-name">{homeName(u)} {typeLabel(u)}</span>
                    <span className="home-meta">{ok ? levelsLabel(u) + (u.selection === "provisional" ? " · provisional" : "") : HOME_BEING_CONFIRMED}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {lockNote && <p className="home-note" role="status">{lockNote}</p>}
          {more && <button className="more-homes" onClick={() => body.current?.scrollBy({ top: 160, behavior: "smooth" })}>See more homes ↓</button>}
        </>
      )}
    </div>
  );
}

/** A Sky Villa's card: what is available now and what is being prepared (both from the data, never invented). */
function SkyVillaStatus({ m }: { m: TypeMedia }) {
  const prep = preparingLine(m);
  return (
    <section className="sv-status" aria-label="What is available for this home">
      <p className="sv-now"><span className="sv-k">Shown now</span> Its position on the tower, and an indicative view from its side.</p>
      {prep && <p className="sv-prep">{prep}</p>}
    </section>
  );
}

export function HomeView({ idx, u, floor, onFloor, onBack, onEnquire, onPlan, onOutlook }: { idx: AmayaIndex; u: UnitInfo; floor: number | null; onFloor: (l: number) => void; onBack: () => void; onEnquire: () => void; onPlan?: () => void; onOutlook?: () => void }) {
  const prov = provenanceLabel(u.conf);
  const note = selectionNote(u);
  const detail = selectionDetail(u);
  const level = floor !== null && u.levels.includes(floor) ? floor : u.primaryLevel;
  const media = mediaFor(idx.media, u.type);
  // An action appears only when what it opens exists (a Sky Villa has no plan sheet yet, so no "Open the floor plan").
  const actions = homeActions({ hasPlan: !!onPlan && planKeyFor(u, level) !== null, hasOutlook: !!onOutlook, sheetHref: u.type === "SKYVILLA" ? media.official_sheet : null, backLevel: level });
  const run: Partial<Record<HomeAction["id"], () => void>> = { plan: onPlan, outlook: onOutlook, enquire: onEnquire, back: onBack };
  return (
    <div className="panel-body is-home">
      {/* Fix phase (BUG-08): the same name the home list uses ("South-east 3 BHK"), with where it is, from the register. */}
      <h1 className="title" tabIndex={-1}>{homeName(u)} {typeLabel(u)}</h1>
      <p className="lede home-where">Tower {u.tower} · {levelsLabel(u)} · {u.id}</p>
      <p className="sr-only">{unitTitle(u)}</p>
      {FACING[u.corners[0] ?? ""] && <p className="home-facing" data-testid="home-facing">Faces {FACING[u.corners[0]!]}</p>}
      {u.levels.length > 1 && (
        <div className="seg" role="group" aria-label="Level shown on the plan">
          {u.levels.map((l, i) => (
            <button key={l} className={`seg-btn${l === level ? " is-on" : ""}`} aria-pressed={l === level} onClick={() => onFloor(l)}>
              {i === 0 ? "Lower" : "Upper"} level · {l}
            </button>
          ))}
        </div>
      )}
      {/* The actions come first: on a 1366x768 laptop and on a phone they must be on screen without scrolling (UI audit P0).
          Order (ux/02 §2.5): primary, then secondary, then the tertiary Back, which names its parent floor. Labels: homeActions.ts. */}
      <div className="actions">
        {actions.map((a) => a.href
          ? <a key={a.id} className={`btn${a.tone === "primary" ? "" : " btn-ghost"}`} href={a.href} target="_blank" rel="noopener">{a.label}<span className="sr-only"> (opens in a new tab)</span></a>
          : <button key={a.id} className={a.tone === "tertiary" ? "btn btn-tertiary" : a.tone === "primary" ? "btn" : "btn btn-ghost"} onClick={run[a.id]}>{a.label}</button>)}
      </div>
      {isSelectable(u) && <div className="cmpx-card"><AddToCompare u={u} /></div>}
      <CompareTray idx={idx} />
      <details className="more-info">
        <summary>About this home</summary>
        <PlanView idx={idx} tower={u.tower} level={level} selected={u.id} />
        <p className={`layout-line tone-${prov.tone}`}>{prov.text}</p>
        {u.type === "SKYVILLA" && <SkyVillaStatus m={media} />}
        {note && <p className="note">{note}</p>}
        {detail && <details className="how"><summary>How we know</summary><p>{detail}</p></details>}
        <p className="fineprint">Prices and availability are not shown. Areas shown are super built-up areas as published; carpet areas will be provided by the developer.</p>
      </details>
    </div>
  );
}
