import type { StillTarget } from "@/components/hero/RegisteredStill";
import type { Shot } from "@/lib/data/useAmaya";
import { isSelectable, unitTitle } from "@/lib/data/rules";
import type { AmayaIndex, UnitInfo } from "@/lib/data/register";
import type { TowerId } from "@/lib/state/store";
import type { MoveStatus } from "@/lib/hero/moveStatus";

/* Plain-text helpers shared by the experience: labels, announcements, tooltips. No state. */

export const levelTag = (t: string) => (t === "SKYVILLA" ? "Sky Villas" : t.startsWith("DUPLEX") ? "Duplex" : "");
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** "From the <side>" with the side as a true compass direction (registry `side`, from the camera's bearing); the hero names the highway. */
export const sideName = (s: Shot | undefined) => (!s ? "" : s.side ? `From the ${s.side}${s.stop === 0 ? " · SG Highway" : ""}` : s.label);

/** Map-style dial (north up): the compass bearing from the towers to the camera. */
export function dialAngle(s: Shot): number {
  return s.bearing ?? 90;
}

// ---- WP-U1 copy (ux/02 §1.1, §1.4, §2.1, §2.3, §2.4, §2.11). Honest wording: no availability claims.
export const LANDING_HINT = "Choose a tower to see its floors and homes.";
export const DIMMED_LEGEND = "Dimmed floors: homes being confirmed.";
export const DIMMED_LEGEND_SHORT = "homes being confirmed";
export const NO_CONFIRMED_SUFFIX = "no confirmed homes yet";
export const HOME_BEING_CONFIRMED = "Being confirmed";
export const LIGHT_OFF_REASON = "Time of day: not offered from this view";
export const MOVE_FAILED = "That view could not be shown. Staying here.";
export const SKIP_LABEL = "Skip the wait";
export const homeCount = (floor: number, n: number) => `Floor ${floor}: ${n} ${n === 1 ? "home" : "homes"}`;
export const backToFloor = (floor: number) => `Back to floor ${floor}`;

/** The status line text for a move (ux/02 §1.4). Null when nothing is moving. */
export function statusLine(s: MoveStatus): string | null {
  if (s.phase === "idle") return null;
  if (s.phase === "fallback") return MOVE_FAILED;
  const to = s.destinationLabel;
  if (s.phase === "arriving") return to ? `Arriving at ${to}…` : "Arriving…";
  if (s.phase === "moving") return to ? `Going to ${to}…` : "Moving…";
  return to ? `Loading ${to}…` : "Loading…";
}

export function announcement(idx: AmayaIndex, tower: TowerId | null, floor: number | null, unit: UnitInfo | null): string {
  if (unit) return `${unitTitle(unit)} selected.`;
  if (tower && floor !== null) return `Tower ${tower}, floor ${floor}. ${idx.floor(tower, floor)?.unitIds.length ?? 0} homes.`;
  if (tower) return `Tower ${tower}. Choose a floor.`;
  return "";
}

export function tooltipText(t: StillTarget, idx: AmayaIndex, tower: string | null): string | null {
  if (!tower || t.tower !== tower) {
    if (!t.tower) return null;
    const n = idx.units.filter((u) => u.tower === t.tower).length;
    return `Tower ${t.tower} · ${idx.floorsOf(t.tower as TowerId).length} floors · ${n} homes`;
  }
  const u = t.home ? idx.unitById.get(t.home) : undefined;
  if (!u) return `Tower ${t.tower}`;
  return isSelectable(u) ? unitTitle(u) : `${unitTitle(u)} · configuration being confirmed`;
}
// --- WP-U2 --- (ux/02 §1.5, §1.6, §2.6, §2.12, §2.13: one Back, labelled with its parent)
export const BACK_IMAGES = "Back to the images";
export const BACK_PLAN = "Back to the plan";
export const BACK_TOWERS = "Back to the towers";
export const backToUnit = (id: string) => `Back to ${id}`;
export const backToTower = (t: string) => `Back to Tower ${t}`;
export const STEP_INSIDE = "Step inside";
export const ENQUIRE_HOME = "Enquire about this home";
export const OUTLOOK_BUTTON = "Indicative view from this side";
export const COMPARE_BUTTON = "Compare home types";
export const roomsSummary = (n: number) => `Rooms and sizes (${n})`;
export const stepInsideHere = (room: string) => `Step inside here: ${room}`;
// --- /WP-U2 ---
// --- P7-C1 --- (06 sections 2 and 3: the minimal shell; the honest notes are not changed here)
export const MENU_BUTTON = "Menu";
export const MENU_LABEL = "Menu";
export const MENU_VIEWS = "Views";
export const MENU_TIME = "Time of day";
export const MENU_ELSEWHERE = "Elsewhere";
export const MENU_IMAGES = "Images";
export const MENU_LOCATION = "Location";
export const MENU_STORY = "Project story";
export const MENU_REPLAY = "Replay the arrival";
export const MENU_PRESENT = "Present the story (90 s)";
export const PROGRESS_LABEL = "Walkthrough progress";
export const PROGRESS_VISITED = "visited";
/** Sentence-case names of the time-of-day presets (N6, ux/02 section 2.11). */
export const LIGHT_LABEL: Record<string, string> = { morning: "Morning", day: "Day", golden: "Golden hour", sunset: "Sunset", blue: "Blue hour", night: "Night" };
/** The view's name in the list of views (the hero is "Four sides"). */
export const viewRowLabel = (s: Shot) => (s.role === "hero" ? "Four sides" : s.label);
// --- /P7-C1 ---

// ---- Compare homes (S4). In-session only; no price, availability, shortlist or sharing words.
export const COMPARE_HOMES = "Compare homes";
export const COMPARE_ADD = "Add to compare";
export const COMPARE_REMOVE = "Remove from compare";
export const COMPARE_ADD_LABEL = "Add to compare";
export const COMPARE_REMOVE_LABEL = "Remove from compare";
export const COMPARE_OPEN = "Compare homes";
export const COMPARE_CLEAR = "Clear";
export const COMPARE_SAME_HEAD = "Same in all";
export const COMPARE_TRAY_LABEL = "Homes to compare";
export const compareCount = (n: number) => (n === 0 ? "No homes to compare" : n === 1 ? "1 home to compare" : `${n} homes to compare`);
