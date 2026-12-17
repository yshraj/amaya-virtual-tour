"use client";

import { useEffect, useState } from "react";
import { loadIdMask, type IdMask } from "@/lib/hero/idMask";
import type { AmayaData, HeroSidecar, Orientation } from "@/lib/data/useAmaya";

/* Shared loaders for the image experience: viewport class, pick masks (cached per still), the visibility table. */

export const PHONE_MQ = "(max-width: 760px)";

/** Viewport class, known only on the client (null during the static pre-render). */
export function useViewport(): { orientation: Orientation; phone: boolean } | null {
  const [vp, setVp] = useState<{ orientation: Orientation; phone: boolean } | null>(null);
  useEffect(() => {
    const port = window.matchMedia("(orientation: portrait)"), phone = window.matchMedia(PHONE_MQ);
    const upd = () => setVp({ orientation: port.matches ? "portrait" : "landscape", phone: phone.matches });
    upd(); port.addEventListener("change", upd); phone.addEventListener("change", upd);
    return () => { port.removeEventListener("change", upd); phone.removeEventListener("change", upd); };
  }, []);
  return vp;
}

const masks = new Map<string, Promise<IdMask>>();
export function maskFor(sc: HeroSidecar, data: AmayaData): Promise<IdMask> {
  let p = masks.get(sc.image.id);
  if (!p) {
    p = loadIdMask(`/${sc.image.id}`, data.idIndex, (id) => data.idx.unitById.get(id)?.tower);
    masks.set(sc.image.id, p);
    p.catch(() => masks.delete(sc.image.id));
  }
  return p;
}

/** Visible pixels of every home in every turnable view (visual-test/phase4/make_visibility.py, from the ID masks). */
let visCache: Promise<Record<string, Record<string, number>>> | null = null;
export const loadVisibility = () => {
  visCache ??= fetch("/data/visibility.json").then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).then((d) => d.views);
  visCache.catch(() => { visCache = null; });
  return visCache;
};
export const VISIBLE_PX = 40;
