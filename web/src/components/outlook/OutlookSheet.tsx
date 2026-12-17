"use client";

import { useEffect, useMemo, useState } from "react";
import Panorama from "@/components/outlook/Panorama";
import type { UnitInfo } from "@/lib/data/register";
import type { TowerId } from "@/lib/state/store";
import { parentLabel } from "@/components/experience/navigation";
import { ENQUIRE_HOME } from "@/components/experience/text";
import { SIDE_BEARING, wind } from "@/lib/data/bearing";
import { bandFor, outlookSides } from "@/lib/data/outlookSides";

/*
 * N4 window views (view=outlook): the 360-degree view from a home's side at the nearest height band, labelled indicative.
 * Which views a home gets (data/outlook.json, visual-test/phase4/orbit/panos.py):
 *  - its living-room side: east for the 01 and 04 corners (the highway), west for 02 and 03;
 *  - its end side too, where the row is open: south for tower A's south homes, north for tower C's north homes
 *    (tower B's north and south homes look at towers C and A, 56 m away: no separate view is offered, and the sheet says so).
 * Band: the nearest of floors 5, 15 and 25.
 */

export interface OutlookView { key: string; side: string; band: string; level: number; yaw: number; src: string; small: string }
interface OutlookData { northOffsetDeg: number; views: OutlookView[] }

let cache: Promise<OutlookData> | null = null;
export function loadOutlook(): Promise<OutlookData> {
  cache ??= fetch("/data/outlook.json").then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); });
  cache.catch(() => { cache = null; });
  return cache;
}

const BEARING = SIDE_BEARING;

export { outlookSides, bandFor };

export default function OutlookSheet({ u, floor, tower, onClose, onEnquire, onLocation }: { u: UnitInfo | null; floor: number; tower: TowerId; onClose: () => void; onEnquire?: () => void; onLocation?: () => void }) {
  const [data, setData] = useState<OutlookData | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => { loadOutlook().then(setData).catch(() => setErr(true)); }, []);
  const sides = useMemo(() => (u ? outlookSides(u) : ["east", "west"]), [u]);
  const [side, setSide] = useState(sides[0]!);
  useEffect(() => { setSide(sides[0]!); }, [sides]);
  const band = bandFor(floor);
  const v = data?.views.find((x) => x.side === side && x.band === band) ?? null;
  const [heading, setHeading] = useState(0);
  const north = data?.northOffsetDeg ?? 13.64;
  const bearing = Math.round((((BEARING[side] ?? 0) + north + heading) % 360 + 360) % 360);
  const levelOfBand = v?.level ?? (band === "low" ? 5 : band === "mid" ? 15 : 25);
  const innerEnd = u && tower === "B" && sides.length === 1;
  return (
    <section className="outlook" role="region" aria-label="View from this home" data-testid="outlook" data-view={v?.key ?? "none"}>
      {/* WP-U2 (ux/02 §1.5, §1.6): the one Back, first in the view, named for where it came from */}
      <button className="ol-back" onClick={onClose} data-testid="outlook-back"><span aria-hidden="true">‹ </span>{parentLabel.outlook(u?.id ?? null, floor, tower)}</button>
      {v ? <Panorama key={v.key} small={`/${v.small}`} full={`/${v.src}`} yawRange={110} pitch={-4} pitchPortrait={-16} onHeading={setHeading}
        label={`Indicative view ${side}ward from about floor ${levelOfBand} of tower ${tower}`} /> :
        <p className="pano-msg">{err || data ? "This view has not been rendered yet." : "Loading the view…"}</p>}
      {/* Sprint 3 (3.2): a small compass that turns with the drag, so the words below are also a picture. The needle is north. */}
      <svg className="ol-dial" viewBox="-30 -30 60 60" role="img" aria-label={`Compass: looking ${wind(bearing)}`} data-testid="outlook-dial" data-bearing={bearing}>
        <circle r="26" className="ol-dial-ring" />
        <g transform={`rotate(${-bearing})`} className="ol-dial-rose">
          <path d="M0 -13 L4.2 3 L0 0 L-4.2 3 Z" className="ol-dial-n" />
          <path d="M0 14 L2.4 3 L0 5 L-2.4 3 Z" className="ol-dial-s" />
          <text transform={`translate(0 -19) rotate(${bearing})`} textAnchor="middle" dominantBaseline="central" className="ol-dial-t">N</text>
        </g>
        <path d="M0 -26 L3.2 -31 L-3.2 -31 Z" className="ol-dial-look" />
      </svg>
      <div className="ol-block">
        <p className="ps-crumb">{u ? `${u.id}, ` : ""}tower {tower}, floor {floor}</p>
        <h2 className="ol-title">View to the {side}{side === "east" ? ", over SG Highway" : ""}</h2>
        <p className="ol-sub">Looking {wind(bearing)} ({bearing}°). Seen from about floor {levelOfBand}: indicative, from our model of the surroundings.</p>
        {sides.length > 1 && (
          <div className="seg" role="group" aria-label="Side">
            {sides.map((s) => <button key={s} className={`seg-btn${s === side ? " is-on" : ""}`} aria-pressed={s === side} onClick={() => setSide(s)}>{s[0]!.toUpperCase() + s.slice(1)}</button>)}
          </div>
        )}
        {innerEnd && <p className="ol-note">This home&apos;s other side faces tower {u!.corners[0]?.includes("S") ? "A" : "C"}, 56 m away.</p>}
        <div className="actions">
          {onEnquire && <button className="btn" onClick={onEnquire}>{ENQUIRE_HOME}</button>}
          {onLocation && <button className="btn btn-ghost" onClick={onLocation} data-testid="outlook-map">Show on the map</button>}
        </div>
      </div>
    </section>
  );
}
