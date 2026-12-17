import { create } from "zustand";
import { p7Flags } from "@/lib/flags";

/*
 * Global selection state + URL sync helpers. Shape only: NO business logic, no data fetching, no
 * availability or pricing. Validity against the register is checked in lib/data/rules.ts (normaliseSelection).
 */

export type TowerId = "A" | "B" | "C";
/** hero = pre-rendered images (the default); location = map of the surroundings. The buyer-facing live 3D view was removed on 2026-11-24 (owner decision); old ?view=explore links open the images. */
export type ViewMode = "hero" | "location";
/**
 * The `view` key (docs/amaya-next-phase/15_STATE_AND_LINKS.md): location is a mode of its own; plan, tour and outlook open over the
 * images for the chosen home and need a home (or a floor, for outlook), see normaliseSelection.
 */
export type View = "location" | "plan" | "tour" | "outlook" | "story";
export type Light = "morning" | "golden" | "sunset" | "blue" | "night";
export const LIGHTS: readonly Light[] = ["morning", "golden", "sunset", "blue", "night"];

export interface Selection {
  tower: TowerId | null;
  floor: number | null;
  unit: string | null;
  view: View | null;
  /** Which pre-rendered view is shown (camera id, e.g. "H1d"); validated against data/shots.json. null = the hero for the screen orientation. */
  shot: string | null;
  /** Room of the walkthrough (view=tour only). */
  room: string | null;
  /** Time of day; null = day. */
  light: Light | null;
}

export interface SelectionStore extends Selection {
  setSelection: (patch: Partial<Selection>) => void;
  reset: () => void;
}

export const EMPTY_SELECTION: Selection = { tower: null, floor: null, unit: null, view: null, shot: null, room: null, light: null };

export const useSelectionStore = create<SelectionStore>()((set) => ({
  ...EMPTY_SELECTION,
  setSelection: (patch) => set(patch),
  reset: () => set(EMPTY_SELECTION),
}));

const TOWERS: readonly TowerId[] = ["A", "B", "C"];
const VIEWS: readonly View[] = ["location", "plan", "tour", "outlook", "story"];
const ROOM_RE = /^[a-z0-9-]{1,48}$/;   // tour room ids, e.g. lower-double-height-living-room (31)
const UNIT_RE = /^[A-Za-z0-9_-]{1,32}$/;
const SHOT_RE = /^[A-Za-z0-9_]{1,16}$/;

/** Parse query params into a Selection. Unknown or malformed values become null (never throws). */
export function parseSelection(params: URLSearchParams | string): Selection {
  const p = typeof params === "string" ? new URLSearchParams(params) : params;
  const tower = p.get("tower");
  const floorRaw = p.get("floor");
  const unit = p.get("unit");
  const view = p.get("view");
  const shot = p.get("shot");
  const room = p.get("room");
  const light = p.get("light");
  const floor = floorRaw !== null && /^-?\d{1,3}$/.test(floorRaw) ? Number(floorRaw) : null;
  return {
    tower: TOWERS.includes(tower as TowerId) ? (tower as TowerId) : null,
    floor,
    unit: unit !== null && UNIT_RE.test(unit) ? unit : null,
    view: VIEWS.includes(view as View) ? (view as View) : null,
    shot: shot !== null && SHOT_RE.test(shot) ? shot : null,
    room: room !== null && ROOM_RE.test(room) && view === "tour" ? room : null,
    light: LIGHTS.includes(light as Light) ? (light as Light) : null,
  };
}

/** Serialize a Selection to a query string (without "?"), omitting null fields, in a stable order. */
export function serializeSelection(sel: Selection): string {
  const p = new URLSearchParams();
  if (sel.view) p.set("view", sel.view);
  if (sel.shot) p.set("shot", sel.shot);
  if (sel.tower) p.set("tower", sel.tower);
  if (sel.floor !== null) p.set("floor", String(sel.floor));
  if (sel.unit) p.set("unit", sel.unit);
  if (sel.room && sel.view === "tour") p.set("room", sel.room);
  if (sel.light) p.set("light", sel.light);
  return p.toString();
}

/* ------------------------------------------------------------------------------------------------------------------------------------
 * P7-C3: the Back ladder (flag p7nav; `?p7=0` forces it off). Pure functions first; the wiring below uses them.
 * Ladder: Project > Tower > Floor > Home > Walkthrough(room). Plan, outlook, story and location are side trips from the Home.
 * ---------------------------------------------------------------------------------------------------------------------------------- */

/** Overlay destinations: the camera shots a side trip moves to (the plan's top view, the project story's neighbourhood view). */
export function isOverlayShot(id: string | null): boolean {
  return id !== null && (id.startsWith("TOP") || id.startsWith("NBHD"));
}

/**
 * The parent of a ladder state, as a patch of selection keys (null at the overview). `fromPlan` is the one fact that is not in the
 * URL: an outlook or a story opened from the plan returns to the plan, otherwise to the home (navigation.ts keeps the origin in memory).
 */
export function parentOf(sel: Selection, fromPlan = false): Partial<Selection> | null {
  if (sel.view === "story") return fromPlan && sel.unit ? { view: "plan", room: null } : { view: null, room: null };
  if (sel.view === "tour") return { view: "plan", room: null };
  if (sel.view === "plan") return { view: null, room: null };
  if (sel.view === "outlook") return fromPlan && sel.unit ? { view: "plan", room: null } : { view: null, room: null };
  if (sel.view === "location") return { view: null };
  if (sel.unit) return { unit: null };
  if (sel.floor !== null) return { floor: null };
  if (sel.tower) return { tower: null };
  return null;
}

/**
 * The keys that make a ladder level: tower, floor, home and view. Camera, light and room are not levels: a room change inside the
 * walkthrough replaces the entry (the recorded I-13 model, owner decision open), so room is left out here on purpose.
 */
function ladderKeys(sel: Selection): string {
  return [sel.tower ?? "", sel.floor ?? "", sel.unit ?? "", sel.view ?? ""].join("|");
}

/** True when two selections are the same ladder level (the camera and the light do not count). */
export function sameLadderLevel(a: Selection, b: Selection): boolean {
  return ladderKeys(a) === ladderKeys(b);
}

/** Query keys that belong to the flags and debug switches (`p7ui`, `p7nav`, `debug`...). Kept in the URL under p7nav only. */
const KEPT_KEY = /^(p7|debug)/;

/** The Back ladder's URL (state -> url): the ladder keys and, under p7nav, the flag keys the page was opened with. */
export function urlQuery(sel: Selection, kept: readonly [string, string][] = []): string {
  const base = serializeSelection(sel);
  if (kept.length === 0) return base;
  const p = new URLSearchParams(base);
  for (const [k, v] of kept) p.set(k, v);
  return p.toString();
}

/** url -> state: the same parser the URL always used (the ladder's round trip). */
export const stateFromUrl = (search: string): Selection => parseSelection(search);

/* --- p7nav runtime state (read once at sync setup: the store rewrites the query string on every change) --- */
let navOn = false;
let kept: [string, string][] = [];
/** The camera shot of the current history entry when it last rested (not mid-move, not an overlay shot). */
let restShot: string | null = null;

/** True when the Back ladder (p7nav) is on for this page. */
export const ladderOn = (): boolean => navOn;

/**
 * Mark the camera as resting on the current entry (Experience calls this when a move ends). An overlay shot is never a rest: the plan's
 * top view and the neighbourhood view are side trips, and the entry they start from keeps the view the buyer left.
 */
export function noteRestShot(): void {
  if (typeof window === "undefined") return;
  const id = useSelectionStore.getState().shot;
  if (!isOverlayShot(id)) restShot = id;
}

/**
 * True when the previous history entry is the parent the patch names (same ladder level, camera ignored). Then the in-app Back can be
 * history.back(), so browser Forward still walks the child and the two Backs stay one ladder.
 */
export function previousEntryIs(patch: Partial<Selection>): boolean {
  if (typeof window === "undefined" || !navOn) return false;
  const prev = (window.history.state as { amaya?: { prev?: string } } | null)?.amaya?.prev;
  if (typeof prev !== "string") return false;
  const cur = useSelectionStore.getState();
  const want: Selection = { ...cur, ...patch };
  return sameLadderLevel(parseSelection(prev.split("?")[1] ?? ""), want);
}

/** Read the current URL into the store (client-only). */
export function hydrateSelectionFromUrl(): void {
  if (typeof window === "undefined") return;
  replaceNext = true;
  const sel = parseSelection(window.location.search);
  restShot = sel.shot;
  useSelectionStore.getState().setSelection(sel);
  replaceNext = false;
  sanitizeQuery();
}

/**
 * AUD-14: a known key whose value is not valid (tower=Z, floor=abc, light=midnight, a room outside a walkthrough...) is dropped from the address, so the
 * URL never claims a state the page is not in. Other keys (flags, debug switches) are left exactly as they were.
 */
export function sanitizedSearch(search: string): string {
  const q = new URLSearchParams(search);
  const ok = parseSelection(q);
  const drop = (k: string, v: unknown) => { if (q.has(k) && v === null) q.delete(k); };
  drop("tower", ok.tower); drop("floor", ok.floor); drop("unit", ok.unit); drop("view", ok.view); drop("shot", ok.shot); drop("room", ok.room);
  // `evening` is the panorama walkthrough's own light (read by the tour from the address), not an exterior preset: it is not invalid
  if (q.get("light") !== "evening") drop("light", ok.light);
  return q.toString();
}

export function sanitizeQuery(): void {
  if (typeof window === "undefined") return;
  const qs = sanitizedSearch(window.location.search);
  if (qs !== window.location.search.replace(/^\?/, "")) window.history.replaceState(window.history.state, "", `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`);
}

/**
 * Mirror store changes into the URL with history.replaceState (no navigation, no reload).
 * Returns an unsubscribe function. Client-only.
 */
let replaceNext = false;
/** Apply a patch without creating a browser-history entry (URL normalisation, hero-view switches). */
export function replaceSelection(patch: Partial<Selection>): void {
  replaceNext = true;
  useSelectionStore.getState().setSelection(patch);
}

/**
 * WP-T3 (J-19): a browser Back or Forward during a camera move. The engine (moveEngine.ts) sets `hold`: it takes the move over, runs it to
 * the state the URL names, and calls `apply` on landing. Without a hold, the selection applies at once, as before.
 */
export const popGate: { hold: ((sel: Partial<Selection>, apply: () => void) => boolean) | null } = { hold: null };

export function syncSelectionToUrl(): () => void {
  if (typeof window === "undefined") return () => {};
  navOn = p7Flags(window.location.search).p7nav;
  kept = navOn ? [...new URLSearchParams(window.location.search).entries()].filter(([k]) => KEPT_KEY.test(k)) : [];
  // Every journey step (tower, floor, home, view; going down OR up, e.g. Esc) pushes a history entry, so the browser Back button always
  // returns to the previous view (criterion F5). replaceSelection() changes replace the current entry.
  const onPop = () => {
    replaceNext = true;
    const sel = parseSelection(window.location.search);
    restShot = sel.shot;
    const apply = () => useSelectionStore.getState().setSelection(sel);
    if (popGate.hold?.(sel, apply)) return;
    apply();
  };
  window.addEventListener("popstate", onPop);
  const unsub = useSelectionStore.subscribe((s, p) => {
    // the walkthrough engine the buyer chose (?walk=live) belongs to the tour only; it survives the store's own rewrites so a refresh reopens the same engine
    const wk = s.view === "tour" ? new URLSearchParams(window.location.search).get("walk") : null;
    const keep0: [string, string][] = wk ? [...(navOn ? kept : []).filter(([k]) => k !== "walk"), ["walk", wk]] : navOn ? kept : [];
    // S5: a sales-office loop (?presenter=loop[&ptower=A]) survives the story's own rewrites, so a reload (a power cut, a browser refresh) comes back to the same loop
    const sp = new URLSearchParams(window.location.search), pl: [string, string][] = sp.get("presenter") === "loop" ? [["presenter", "loop"], ...(sp.get("ptower") ? [["ptower", sp.get("ptower")!] as [string, string]] : []), ...(sp.get("idle") ? [["idle", sp.get("idle")!] as [string, string]] : [])] : [];
    const keep: [string, string][] = pl.length ? [...keep0.filter(([k]) => k !== "presenter" && k !== "ptower" && k !== "idle"), ...pl] : keep0;
    const qs = keep.length ? urlQuery(s, keep) : serializeSelection(s);
    const next = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
    // room and light are adjustments within a place (15 §15.1): they replace the entry, like the camera (shot)
    const replace = replaceNext || sameLadderLevel(s, p);
    replaceNext = false;
    if (next === `${window.location.pathname}${window.location.search}${window.location.hash}`) return;
    if (replace) { window.history.replaceState(window.history.state, "", next); return; }
    // A ladder step (any mode). The entry being left first goes back to its resting camera, because the camera moves that started this step
    // (the plan's rise to the top view) have already written their shot into it: Back from the plan returns to the home with the view the
    // buyer left, not the plan's top view (2026-12-02 product pass). Then the new entry is pushed with the current camera.
    const leftQs = urlQuery({ ...p, shot: restShot }, kept);
    const left = `${window.location.pathname}${leftQs ? `?${leftQs}` : ""}${window.location.hash}`;
    window.history.replaceState(window.history.state, "", left);
    window.history.pushState(navOn ? { amaya: { prev: left } } : null, "", next);
    restShot = s.shot;
  });
  return () => { unsub(); window.removeEventListener("popstate", onPop); navOn = false; };
}
