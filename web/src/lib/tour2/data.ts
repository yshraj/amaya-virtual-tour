/*
 * Loads the v2 tour data and its shell (browser). All files are static and local (public/data/tours, public/media/tour2); nothing is fetched elsewhere.
 * The shell files are copies of docs/amaya-interior-v2/shell/<home>.json (made by hand for now; re-copy when the shell changes).
 */
import { dbgEvent } from "@/lib/debug/transitions";
import { parseTour, type ShellData, type Tour, type Door } from "./model";
import { normaliseTour } from "./levels";

export interface TourBundle { tour: Tour; shell: ShellData | null; toSite: { dx: number; dy: number } | null }
export type HomeKind = "simplex" | "duplex";
const cache = new Map<string, Promise<TourBundle>>();

interface RawShell {
  doors?: { id: string; axis?: "x" | "y"; at?: number; span?: [number, number] | null; level?: string; state_in_render?: string }[];
  void?: { upper_void_rect?: number[]; upper_balcony_rect?: number[]; lower_rect?: number[]; spans?: string[] };
  stair?: { lower_rect?: number[]; upper_rect?: number[] };
  to_site?: { dx: number; dy: number } | null;
}

/** Turns the raw shell JSON into what the viewer uses: doors with an axis and a span, and the void and stair rectangles. */
export function shellFromRaw(raw: RawShell): ShellData {
  const doors: Door[] = [];
  for (const d of raw.doors ?? []) {
    if (d.axis && typeof d.at === "number" && d.span && d.span.length === 2) doors.push({ id: d.id, axis: d.axis, at: d.at, span: d.span, level: d.level, closed: /^closed/i.test(d.state_in_render ?? "") });
  }
  const voids: [number, number, number, number][] = [];
  const stairs: [number, number, number, number][] = [];
  const rect = (r?: number[]) => (r && r.length === 4 ? [r[0]!, r[1]!, r[2]!, r[3]!] as [number, number, number, number] : null);
  for (const r of [raw.void?.upper_void_rect, raw.void?.upper_balcony_rect]) { const x = rect(r); if (x) voids.push(x); }
  for (const r of [raw.stair?.upper_rect, raw.stair?.lower_rect]) { const x = rect(r); if (x) stairs.push(x); }
  return { doors, voids, stairs };
}

/** The v2 walkthrough for a home type, with its shell. Without the shell the glide cross-fades (no proxy). */
export function loadTour2(kind: HomeKind): Promise<TourBundle> {
  let p = cache.get(kind);
  if (!p) {
    p = (async () => {
      const r = await fetch(`/data/tours/${kind}2.json`);
      if (!r.ok) throw new Error(`tour ${kind} ${r.status}`);
      const tour = normaliseTour(parseTour(await r.json()));
      let shell: ShellData | null = null, toSite: { dx: number; dy: number } | null = null;
      try {
        const s = await fetch(`/media/tour2/${kind}/shell.json`);
        if (s.ok) {
          const j = (await s.json()) as RawShell;
          shell = shellFromRaw(j);
          toSite = j.to_site ?? null;
        }
      } catch (e) { shell = null; dbgEvent("tour2.shell-load-failed", { kind, error: e instanceof Error ? e.message : String(e) }); }
      if (!toSite && tour.to_site) toSite = tour.to_site;
      return { tour, shell, toSite };
    })();
    cache.set(kind, p);
    p.catch(() => cache.delete(kind));
  }
  return p;
}
