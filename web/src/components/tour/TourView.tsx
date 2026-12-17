"use client";

import { useEffect, useMemo, useState } from "react";
import Panorama, { type Hotspot } from "@/components/outlook/Panorama";
import PlanDrawing, { fmtSize, usePlan, type PlanKey } from "@/components/plan/PlanDrawing";
import type { UnitInfo } from "@/lib/data/register";
import { compassWords } from "@/lib/data/rules";

/*
 * N5 walkthrough (view=tour&room=…): the representative simplex or duplex, one 360-degree panorama per room, drawn from the
 * official plan (visual-test/phase5/interiors). Hotspots lead to the rooms in view; the minimap is the same plan drawing as the sheet,
 * with a dot per room and the direction you are looking. Finishes and furniture are illustrative, and the view says so.
 */

interface TourRoom { id: string; name: string; size: string; level: number; plan: PlanKey; cam: [number, number, number]; src: string; small: string; yaw?: number;
  hotspots: { to: string; lon: number; lat: number; dist: number; label?: string }[] }
interface TourData { tour: string; note: string; rooms: TourRoom[] }
const cache = new Map<string, Promise<TourData>>();
export function loadTour(t: string): Promise<TourData> {
  let p = cache.get(t);
  if (!p) { p = fetch(`/data/tours/${t}.json`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }); cache.set(t, p); p.catch(() => cache.delete(t)); }
  return p;
}

export default function TourView({ tour, u, room, onRoom, onClose, exitLabel = "Back to the plan" }: {
  tour: "simplex" | "duplex"; u: UnitInfo; room: string | null; onRoom: (id: string) => void; onClose: () => void; exitLabel?: string;
}) {
  const [data, setData] = useState<TourData | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => { loadTour(tour).then(setData).catch(() => setErr(true)); }, [tour]);
  const cur = useMemo(() => data?.rooms.find((r) => r.id === room) ?? data?.rooms[0] ?? null, [data, room]);
  const [heading, setHeading] = useState(0);
  const plan = usePlan(cur?.plan ?? null);
  const byId = useMemo(() => new Map((data?.rooms ?? []).map((r) => [r.id, r])), [data]);
  const spots: Hotspot[] = useMemo(() => (cur?.hotspots ?? []).map((h) => {
    const t = byId.get(h.to); return { id: h.to, lon: h.lon, lat: h.lat, label: h.label ?? t?.name ?? h.to, sub: h.label ? t?.name : undefined };
  }), [cur, byId]);
  const corner = u.corners[0] ?? "SE";
  const levels = new Set((data?.rooms ?? []).map((r) => r.level)).size;
  if (err) return <section className="tour" data-testid="tour"><p className="pano-msg">The walkthrough could not be loaded.</p></section>;
  return (
    <section className="tour" role="region" aria-label="Walkthrough of a representative home" data-testid="tour" data-room={cur?.id ?? "none"}>
      {cur ? <Panorama key={cur.id} small={`/${cur.small}`} full={`/${cur.src}`} yaw={cur.yaw ?? 0} pitch={-6} onHeading={setHeading} hotspots={spots} onHotspot={onRoom}
        label={`${cur.name}, representative ${tour} home`} /> : <p className="pano-msg">Loading the walkthrough…</p>}
      <div className="tour-scrim" aria-hidden="true" />
      <div className="tour-block">
        <p className="ps-crumb">Walkthrough, representative {tour === "duplex" ? "duplex" : "3 BHK"}{levels > 1 && cur ? `, ${cur.level === 0 ? "lower" : "upper"} level` : ""}</p>
        <h2 className="ol-title">{cur?.name ?? ""}</h2>
        {cur?.size && <p className="tour-size">{fmtSize(cur.size)} as printed on the plan</p>}
        {plan && cur && (
          <div className="tour-map">
            <PlanDrawing plan={plan} corner="SE" labels={false} title="Plan of the representative home" className="is-card" />
            <svg className="tour-dots" viewBox={mapBox(plan)} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
              {(data?.rooms ?? []).filter((r) => r.level === cur.level).map((r) => (
                <circle key={r.id} cx={r.cam[0]} cy={-r.cam[1]} r={r.id === cur.id ? 0.42 : 0.3} className={r.id === cur.id ? "is-on" : ""} />
              ))}
              <path className="tour-cone" d={cone(cur.cam[0], -cur.cam[1], heading)} />
            </svg>
          </div>
        )}
        {(levels > 1 ? [0, 1] : [null]).map((lv) => (
          <nav key={String(lv)} className="tour-rooms" aria-label={lv === null ? "Rooms" : lv === 0 ? "Rooms, lower level" : "Rooms, upper level"}>
            {lv !== null && <span className="tour-level">{lv === 0 ? "Lower level" : "Upper level"}</span>}
            {(data?.rooms ?? []).filter((r) => lv === null || r.level === lv).map((r) => (
              <button key={r.id} className={`tour-room${r.id === cur?.id ? " is-on" : ""}`} aria-current={r.id === cur?.id} onClick={() => onRoom(r.id)}>{r.name}</button>
            ))}
          </nav>
        ))}
        <p className="ol-note">
          Representative home{corner !== "SE" ? `, shown as the south-east home; ${u.id} is its mirror image (${compassWords(corner)} corner)` : ""}. Layout from the official plan;
          finishes, furniture and the view outside are illustrative.
        </p>
        <div className="actions"><button className="btn btn-ghost" onClick={onClose}>{exitLabel}</button></div>
      </div>
    </section>
  );
}

/** The minimap's viewBox: the same bounds the plan drawing uses for the south-east home (labels off: 0.25 m pad). */
function mapBox(plan: { footprint: [number, number][]; shapes: Record<string, [number, number, number, number][]> }) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const grow = (x: number, y: number) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (-y < y0) y0 = -y; if (-y > y1) y1 = -y; };
  for (const [x, y] of plan.footprint) grow(x, y);
  for (const rs of Object.values(plan.shapes)) for (const [x, y, w, h] of rs) { grow(x, y); grow(x + w, y + h); }
  return `${x0 - 0.25} ${y0 - 0.25} ${x1 - x0 + 0.5} ${y1 - y0 + 0.5}`;
}
/** A view cone on the minimap: the image centre faces east (+x); heading turns it clockwise. */
function cone(x: number, y: number, heading: number) {
  const a = (heading * Math.PI) / 180, f = 0.5, L = 2.2;
  const p = (t: number) => `${x + L * Math.cos(a + t)},${y + L * Math.sin(a + t)}`;
  return `M${x},${y} L${p(-f)} A${L},${L} 0 0 1 ${p(f)} Z`;
}
