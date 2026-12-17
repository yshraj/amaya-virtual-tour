"use client";

import { useMemo } from "react";
import type { AmayaIndex, UnitInfo } from "@/lib/data/register";
import { compassWords, isSelectable } from "@/lib/data/rules";
import type { TowerId } from "@/lib/state/store";

/*
 * Floor plan drawn from the register's own footprint polygons (public/data/amaya_units.json, tower-local metres:
 * X east, Y north). Oriented as seen from SG Highway, like the hero still: east (the highway side) at the bottom,
 * north to the right. Deliberately shows NO areas: the traced polygons are not carpet areas.
 */

type Pt = [number, number];
const toSvg = ([x, y]: Pt): Pt => [y, x]; // east down, north right (a rotation of the usual north-up plan)

function centroid(poly: Pt[]): Pt {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i]!, [x1, y1] = poly[(i + 1) % poly.length]!;
    const f = x0 * y1 - x1 * y0;
    a += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f;
  }
  return a ? [cx / (3 * a), cy / (3 * a)] : poly[0] ?? [0, 0];
}

export function homeName(u: UnitInfo): string {
  const c = u.corners.length === 1 ? compassWords(u.corners[0] ?? "") : u.id.endsWith("S") ? "south" : "north";
  return c.charAt(0).toUpperCase() + c.slice(1);
}

interface Props {
  idx: AmayaIndex;
  tower: TowerId;
  level: number;
  selected: string | null;
  onPick?: (u: UnitInfo) => void;
}

export default function PlanView({ idx, tower, level, selected, onPick }: Props) {
  const homes = useMemo(() => {
    const ids = idx.floor(tower, level)?.unitIds ?? [];
    return ids.flatMap((id) => {
      const u = idx.unitById.get(id);
      const fp = u?.raw.footprints.find((f) => f.level === level);
      if (!u || !fp) return [];
      const pts = fp.polygon.map((p) => toSvg(p as Pt));
      return [{ u, pts, c: toSvg(centroid(fp.polygon as Pt[])) }];
    });
  }, [idx, tower, level]);
  const box = useMemo(() => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const h of homes) for (const [x, y] of h.pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const m = 2.2;
    return Number.isFinite(x0) ? { x: x0 - m, y: y0 - m, w: x1 - x0 + 2 * m, h: y1 - y0 + 2 * m + 3.2 } : { x: 0, y: 0, w: 1, h: 1 };
  }, [homes]);
  if (!homes.length) return null;
  const sel = homes.find((h) => h.u.id === selected);
  return (
    <figure className="plan">
      <svg viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} role="img"
        aria-label={`Floor ${level} plan of tower ${tower}${sel ? `, ${homeName(sel.u).toLowerCase()} home highlighted` : ""}. The highway side is at the bottom, north to the right.`}>
        {homes.map(({ u, pts, c }) => {
          const on = u.id === selected, ok = isSelectable(u);
          const cls = `plan-home${on ? " is-on" : ""}${ok ? "" : " is-locked"}${onPick && ok ? " is-pickable" : ""}`;
          return (
            <g key={u.id} className={cls} onClick={onPick && ok ? () => onPick(u) : undefined}>
              <polygon points={pts.map((p) => p.join(",")).join(" ")} vectorEffect="non-scaling-stroke" />
              <text className="plan-name" x={c[0]} y={c[1]} textAnchor="middle" dominantBaseline="middle" fontSize={1.5}>{homeName(u)}</text>
            </g>
          );
        })}
        <g className="plan-compass" transform={`translate(${box.x + box.w - 2.4} ${box.y + box.h - 1.6})`} aria-hidden="true">
          <path d="M -1.6 0 L 1.6 0 M 0.6 -0.8 L 1.6 0 L 0.6 0.8" vectorEffect="non-scaling-stroke" />
          <text x={-2.2} y={0} textAnchor="end" dominantBaseline="middle" fontSize={1.3}>N</text>
        </g>
        <text className="plan-road" x={box.x + box.w / 2} y={box.y + box.h - 1.2} textAnchor="middle" fontSize={1.3}>SG Highway side (east)</text>
      </svg>
      <figcaption>Indicative layout, traced from the official floor plans. Not for measurement.</figcaption>
    </figure>
  );
}
