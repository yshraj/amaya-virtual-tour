"use client";

import PlanDrawing, { usePlan, type PlanData } from "@/components/plan/PlanDrawing";
import { TYPE_AREA } from "@/lib/data/homeFacts";

/*
 * N2: the three home types side by side. Every figure is counted from the room names on the official plan sheets or is the official
 * super built-up area; nothing is measured or invented. The Sky Villa has no traced sheet yet, so only its official facts are given.
 */

const count = (ps: (PlanData | null)[], re: RegExp) => ps.reduce((n, p) => n + (p?.rooms.filter((r) => re.test(r.name)).length ?? 0), 0);

export default function CompareTypes({ current, onClose }: { current: "simplex" | "duplex" | "skyvilla"; onClose: () => void }) {
  const s = usePlan("simplex"), dl = usePlan("duplex_lower"), du = usePlan("duplex_upper");
  const cols = [
    { k: "simplex", name: "3 BHK simplex", sba: TYPE_AREA.simplex, levels: "1", plans: [s] },
    { k: "duplex", name: "Duplex", sba: TYPE_AREA.duplex, levels: "2", plans: [dl, du] },
    { k: "skyvilla", name: "Sky Villa", sba: TYPE_AREA.skyvilla, levels: "1 (30th floor)", plans: [] as (PlanData | null)[] },
  ] as const;
  const val = (c: (typeof cols)[number], re: RegExp) => (c.plans.length ? String(count([...c.plans], re)) : "See the official sheet");
  const rows: [string, (c: (typeof cols)[number]) => string][] = [
    ["Super built-up area (official)", (c) => c.sba],
    ["Levels", (c) => c.levels],
    ["Bedrooms on the plan", (c) => (c.k === "skyvilla" ? "4 BHK (official)" : val(c, /^Bedroom \d/))],
    ["Toilets", (c) => val(c, /^Toilet( \d)?$/)],
    ["Powder room", (c) => val(c, /^Powder$/)],
    ["Balconies", (c) => val(c, /balcony$/i)],
    ["Private lift and arrival court", () => "Yes"],
    ["Other rooms on the plan", (c) => (c.k === "duplex" ? "Double-height living room, servant room with toilet, puja" : c.k === "simplex" ? "Store, wash" : "See the official sheet")],
  ];
  return (
    <section className="compare" aria-label="The home types compared" data-testid="compare">
      <div className="cmp-head">
        <h2>The home types compared</h2>
        <button className="btn btn-ghost" onClick={onClose}>Back to this plan</button>
      </div>
      <div className="cmp-scroll">
        <table className="cmp-table">
          <thead>
            <tr><td />{cols.map((c) => <th key={c.k} scope="col" className={c.k === current ? "is-on" : ""}>{c.name}{c.k === current ? <small>this home</small> : null}</th>)}</tr>
            <tr className="cmp-plans"><td />{cols.map((c) => (
              <td key={c.k}>{c.plans[0] ? <PlanDrawing plan={c.plans[0]} corner="SE" labels={false} title={`Plan of the ${c.name}`} /> : <p className="cmp-none">No traced sheet yet</p>}</td>
            ))}</tr>
          </thead>
          <tbody>
            {rows.map(([label, f]) => (
              <tr key={label}><th scope="row">{label}</th>{cols.map((c) => <td key={c.k} className={c.k === current ? "is-on" : ""}>{f(c)}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="ps-note">Counted from the room names on the official sales plans. The brochure text calls the duplex a 3 BHK; its plan sheets show four bedrooms. Areas are super built-up areas as published; carpet areas will be provided by the developer.</p>
    </section>
  );
}
