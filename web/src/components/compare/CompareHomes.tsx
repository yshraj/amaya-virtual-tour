"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Dialog from "@/components/ui/Dialog";
import PlanDrawing, { mirrorFor, planKeyFor, usePlan, type PlanData } from "@/components/plan/PlanDrawing";
import { buildCompare, MAX_COMPARE } from "@/lib/data/compare";
import { addCompare, clearCompare, removeCompare, useCompareIds, useCompareNotice } from "@/lib/data/compareState";
import type { AmayaIndex, UnitInfo } from "@/lib/data/register";
import { isSelectable, typeLabel } from "@/lib/data/rules";
import { homeName } from "@/components/plan/PlanView";
import { NORTH_OFFSET_DEG } from "@/lib/data/bearing";
import {
  COMPARE_ADD, COMPARE_ADD_LABEL, COMPARE_CLEAR, COMPARE_HOMES, COMPARE_OPEN, COMPARE_REMOVE, COMPARE_REMOVE_LABEL, COMPARE_SAME_HEAD, COMPARE_TRAY_LABEL, compareCount,
} from "@/components/experience/text";

/*
 * Compare homes (S4): a tray that collects up to three homes in memory, and a sheet that sets them side by side with the differences marked.
 * Only verified or derived fields appear (lib/data/compare.ts). Nothing is stored, shared or put in the URL.
 */

/** "Add to compare" on a home card or a Find a home row; says "Remove from compare" once the home is in the tray. */
export function AddToCompare({ u, className = "" }: { u: UnitInfo; className?: string }) {
  const ids = useCompareIds();
  if (!isSelectable(u)) return null;
  const inTray = ids.includes(u.id);
  return (
    <button type="button" className={`cmpx-add ${className}`} data-testid="compare-add" data-home={u.id} aria-pressed={inTray}
      aria-label={`${inTray ? COMPARE_REMOVE : COMPARE_ADD} ${u.id}`}
      onClick={() => (inTray ? removeCompare(u.id) : addCompare(u))}>
      <span aria-hidden="true">{inTray ? COMPARE_REMOVE_LABEL : COMPARE_ADD_LABEL}</span>
    </button>
  );
}

/** The tray: the chosen homes, Remove each, Clear, and "Compare homes" once there are two. Renders nothing while empty. */
export function CompareTray({ idx }: { idx: AmayaIndex }) {
  const ids = useCompareIds();
  const notice = useCompareNotice();
  const [open, setOpen] = useState(false);
  const live = useRef<HTMLParagraphElement>(null);
  const homes = useMemo(() => ids.map((id) => idx.unitById.get(id)).filter((u): u is UnitInfo => !!u), [ids, idx]);
  // keep the sheet from outliving its homes
  useEffect(() => { if (open && homes.length < 2) setOpen(false); }, [open, homes.length]);
  if (!homes.length && !notice) return null;
  return (
    <section className="cmpx-tray" aria-label={COMPARE_TRAY_LABEL} data-testid="compare-tray">
      <p className="cmpx-tray-h">{compareCount(homes.length)}</p>
      <ul className="cmpx-chips">
        {homes.map((u) => (
          <li key={u.id} className="cmpx-chip" data-home={u.id}>
            <span>{u.id}</span>
            <button type="button" className="cmpx-x" aria-label={`${COMPARE_REMOVE} ${u.id}`} onClick={() => removeCompare(u.id)}><span aria-hidden="true">×</span></button>
          </li>
        ))}
      </ul>
      <div className="cmpx-actions">
        <button type="button" className="btn" disabled={homes.length < 2} onClick={() => setOpen(true)} data-testid="compare-open">{COMPARE_OPEN}</button>
        <button type="button" className="btn btn-ghost" onClick={clearCompare} data-testid="compare-clear">{COMPARE_CLEAR}</button>
      </div>
      {homes.length === 1 && <p className="cmpx-hint">Add one more home to compare.</p>}
      <p ref={live} className="cmpx-notice" role="status" aria-live="polite" data-testid="compare-notice">{notice ?? ""}</p>
      {open && homes.length >= 2 && createPortal(<CompareSheet homes={homes} onClose={() => setOpen(false)} />, document.querySelector(".app") ?? document.body)}
    </section>
  );
}

/** The outline of a drawn plan in metres (footprint and every shape), as PlanDrawing frames it without labels. */
function planSize(p: PlanData): { w: number; h: number } {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const grow = (x: number, y: number) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
  for (const [x, y] of p.footprint) grow(x, y);
  for (const rs of Object.values(p.shapes)) for (const [x, y, w, h] of rs) { grow(x, y); grow(x + w, y + h); }
  return { w: x1 - x0 + 0.5, h: y1 - y0 + 0.5 };
}

function CompareSheet({ homes, onClose }: { homes: UnitInfo[]; onClose: () => void }) {
  const model = useMemo(() => buildCompare(homes), [homes]);
  const plans = { simplex: usePlan("simplex"), duplex_lower: usePlan("duplex_lower"), duplex_upper: usePlan("duplex_upper") };
  const n = homes.length;
  // one scale for every plan: each is drawn at its own width as a share of the widest, so a metre is the same length in every column
  const maxW = Math.max(1, ...homes.flatMap((u) => u.levels.map((l) => { const k = planKeyFor(u, l); const p = k ? plans[k] : null; return p ? planSize(p).w : 0; })));
  return (
    <Dialog label={COMPARE_HOMES} onClose={onClose} className="dialog-compare">
      <div className="cmpx">
        <div className="cmpx-head">
          <h2 tabIndex={-1}>{COMPARE_HOMES}</h2>
          <button type="button" className="btn btn-ghost" onClick={onClose} data-autofocus data-testid="compare-close">Close</button>
        </div>
        <p className="cmpx-summary" data-testid="compare-summary">{model.summary}</p>
        <div className="cmpx-scroll">
          <table className="cmpx-table" data-testid="compare-table" data-cols={n}>
            <thead>
              <tr className="cmpx-names">
                <td className="cmpx-north">
                  <svg viewBox="-14 -20 28 40" width="28" height="40" role="img" aria-label={`North is up, turned ${NORTH_OFFSET_DEG} degrees`} data-testid="compare-north">
                    <g transform={`rotate(${-NORTH_OFFSET_DEG})`}><line x1="0" y1="12" x2="0" y2="-12" /><path d="M0,-15 l-4.5,8 h9z" /></g><text x="0" y="19" textAnchor="middle">N</text>
                  </svg>
                  <span>Plans drawn to one scale</span>
                </td>
                {homes.map((u) => (
                  <th key={u.id} scope="col" data-home={u.id}>{u.id}<small>{homeName(u)} {typeLabel(u)}</small></th>
                ))}
              </tr>
              <tr className="cmpx-plans">
                <td />
                {homes.map((u) => {
                  const corner = u.corners[0] ?? "SE";
                  const levels = u.levels.map((l) => ({ l, key: planKeyFor(u, l) }));
                  return (
                    <td key={u.id} data-testid={`compare-plan-${u.id}`}>
                      {levels.every((x) => !x.key) ? <p className="cmpx-none" data-testid="compare-noplan">No traced sheet yet</p> : levels.map(({ l, key }, i) => {
                        const p = key ? plans[key] : null;
                        if (!p) return <p key={l} className="cmpx-none">{key ? "Loading the plan…" : "No traced sheet yet"}</p>;
                        const s = planSize(p);
                        return (
                          <figure key={l} className="cmpx-fig">
                            <div style={{ width: `${(s.w / maxW) * 100}%` }}>
                              <PlanDrawing plan={p} corner={corner} labels={false} title={`Plan of ${u.id}${u.levels.length > 1 ? (i === 0 ? ", lower level" : ", upper level") : ""}`} />
                            </div>
                            {u.levels.length > 1 && <figcaption>{i === 0 ? "Lower" : "Upper"} level</figcaption>}
                          </figure>
                        );
                      })}
                      {mirrorFor(corner).sx < 0 || mirrorFor(corner).sy < 0 ? <span className="sr-only">Mirrored for the {corner} corner</span> : null}
                    </td>
                  );
                })}
              </tr>
            </thead>
            {model.differing.length > 0 && (
              <tbody data-testid="compare-differs">
                {model.differing.map((r) => (
                  <tr key={r.key} className="cmpx-row is-diff" data-differs="true" data-row={r.key}>
                    <th scope="row"><span className="cmpx-mark" aria-hidden="true" />{r.label}<span className="sr-only">: differs between these homes</span></th>
                    {r.values.map((v, i) => <td key={i}>{v}</td>)}
                  </tr>
                ))}
              </tbody>
            )}
            {model.same.length > 0 && (
              <tbody data-testid="compare-same">
                <tr className="cmpx-samehead"><th scope="colgroup" colSpan={n + 1}>{COMPARE_SAME_HEAD}</th></tr>
                {model.same.map((r) => (
                  <tr key={r.key} className="cmpx-row is-same" data-differs="false" data-row={r.key}>
                    <th scope="row">{r.label}</th>
                    <td colSpan={n}>{r.values[0]}{r.sameNote ? <span className="cmpx-samenote">{r.sameNote}</span> : null}</td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>
        <p className="cmpx-foot">Facing, living-room side and the sun come from the plan corner, not from a survey. The view is indicative. The sun is an illustration of direction, not a daylight study. Areas are the official super built-up area for the home type, not measured per home.</p>
      </div>
    </Dialog>
  );
}
