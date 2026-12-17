"use client";

import { useEffect, useRef, useState } from "react";
import type { Shot } from "@/lib/data/useAmaya";

/*
 * The four sides and the views that explain the surroundings, always in the viewport (no menu): East, North-east, West, South,
 * then From above and Neighbourhood. A small floating glass rail on the right edge; the active view carries one soft highlight.
 * Desktop only: a phone keeps the Menu. It calls the same handlers the Views menu does, so behaviour and URL state are unchanged.
 */
const SIDE = (s: Shot) => (s.side ? s.side.charAt(0).toUpperCase() + s.side.slice(1) : s.label);

export default function ViewDock({ stops, views, cur, moving, onStop, onGo }: {
  stops: Shot[]; views: Shot[]; cur: Shot | undefined; moving?: boolean; onStop: (id: string) => void; onGo: (s: Shot) => void;
}) {
  const sides = [...stops].sort((a, b) => (a.stop ?? 0) - (b.stop ?? 0));
  const top = views.find((v) => v.role === "secondary" && v.id.startsWith("TOP"));
  const nb = views.find((v) => v.role === "secondary" && v.id.startsWith("NBHD"));
  // While the camera is moving, the view on screen is not where it is heading: a press is always handed to the move engine, which
  // continues, reverses or retargets. Only an idle press on the view already shown does nothing.
  // Polish D4: the highlight follows the buyer's last press while the camera travels (it used to stay on the side being left until the
  // move landed, so for up to 3 s the dock showed the wrong selection). The press is forgotten when the move ends or the view changes.
  const [asked, setAsked] = useState<string | null>(null);
  const wasMoving = useRef(false);
  useEffect(() => {
    if (wasMoving.current && !moving) setAsked(null);
    wasMoving.current = !!moving;
  }, [moving]);
  useEffect(() => { if (!moving) setAsked(null); }, [cur?.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const shownId = asked ?? cur?.id;
  const on = (id: string) => shownId === id;
  const idle = (id: string) => moving || cur?.id !== id;
  const press = (id: string, go: () => void) => { if (!idle(id)) return; setAsked(id); go(); };
  if (sides.length === 0 && !top && !nb) return null;
  return (
    <nav className="dock glass ui-layer" aria-label="Views around the towers" data-testid="view-dock">
      <p className="dock-h" aria-hidden="true">Four sides</p>
      {sides.map((s) => (
        <button key={s.id} className="dock-btn" aria-pressed={on(s.id)} onClick={() => press(s.id, () => onStop(s.id))}>{SIDE(s)}</button>
      ))}
      {(top || nb) && <span className="dock-rule" aria-hidden="true" />}
      {top && <button className="dock-btn" aria-pressed={on(top.id)} onClick={() => press(top.id, () => onGo(top))}>From above</button>}
      {nb && <button className="dock-btn" aria-pressed={on(nb.id)} onClick={() => press(nb.id, () => onGo(nb))}>Neighbourhood</button>}
    </nav>
  );
}
