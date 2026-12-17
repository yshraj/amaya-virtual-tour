/*
 * Selection state and URL state (pure). Levels: building -> tower -> floor -> home. Escape steps back one level.
 * URL: ?look=day|sunset|evening|night&t=A|B|C&f=<floor>&h=<unit id>. Unknown or invalid values are dropped.
 */
import type { Selection } from "../proxy/register";

export type LookId = "day" | "sunset" | "evening" | "night";
export const LOOK_IDS: readonly LookId[] = ["day", "sunset", "evening", "night"];
export const LOOK_LABEL: Record<LookId, string> = { day: "Day", sunset: "Sunset", evening: "Evening", night: "Night" };

export type Level = "building" | "tower" | "floor" | "home";

export interface SelState {
  look: LookId;
  tower: string | null;
  floor: number | null;
  home: string | null;
  /** Homes that the buyer can pick (the register status is passed in when selecting). */
  hover: string | null;
}

export const INITIAL: SelState = { look: "day", tower: null, floor: null, home: null, hover: null };

export function levelOf(s: SelState): Level {
  if (s.home) return "home";
  if (s.floor != null) return "floor";
  if (s.tower) return "tower";
  return "building";
}

export type SelAction =
  | { type: "look"; look: LookId }
  | { type: "tower"; tower: string | null }
  | { type: "floor"; floor: number | null; tower?: string }
  | { type: "home"; id: string | null; tower: string; floor: number; status: Selection | string | undefined }
  | { type: "hover"; id: string | null }
  | { type: "back" }
  | { type: "reset" };

export function reduce(s: SelState, a: SelAction): SelState {
  switch (a.type) {
    case "look":
      return { ...s, look: a.look };
    case "tower":
      if (a.tower === s.tower) return s.floor == null && !s.home ? s : { ...s, floor: null, home: null };
      return { ...s, tower: a.tower, floor: null, home: null };
    case "floor":
      return { ...s, tower: a.tower ?? s.tower, floor: a.floor, home: null };
    case "home": {
      if (a.id == null) return { ...s, home: null };
      if (a.status === "excluded") return s; // not selectable until resolved
      return { ...s, tower: a.tower, floor: a.floor, home: a.id };
    }
    case "hover":
      return { ...s, hover: a.id };
    case "back": {
      if (s.home) return { ...s, home: null };
      if (s.floor != null) return { ...s, floor: null };
      if (s.tower) return { ...s, tower: null };
      return s;
    }
    case "reset":
      return { ...INITIAL, look: s.look };
  }
}

/** Parse URL search params. knownIds: the register ids (a home id not in the register is dropped). */
export function parseUrl(search: string, knownIds: ReadonlySet<string>): SelState {
  const p = new URLSearchParams(search);
  const lookRaw = p.get("look");
  const look = (LOOK_IDS as readonly string[]).includes(lookRaw ?? "") ? (lookRaw as LookId) : "day";
  let tower = ["A", "B", "C"].includes(p.get("t") ?? "") ? p.get("t")! : null;
  let floor: number | null = null;
  const f = Number(p.get("f"));
  if (Number.isInteger(f) && f >= 1 && f <= 30) floor = f;
  let home: string | null = null;
  const h = p.get("h");
  if (h && knownIds.has(h)) {
    home = h;
    tower = h.slice(0, 1);
    const lv = Number(h.slice(2, 4));
    floor = Number.isInteger(lv) ? lv : floor;
  }
  if (floor != null && !tower) floor = null;
  return { ...INITIAL, look, tower, floor, home };
}

export function formatUrl(s: SelState): string {
  const p = new URLSearchParams();
  if (s.look !== "day") p.set("look", s.look);
  if (s.tower) p.set("t", s.tower);
  if (s.floor != null) p.set("f", String(s.floor));
  if (s.home) p.set("h", s.home);
  const q = p.toString();
  return q ? `?${q}` : "";
}
