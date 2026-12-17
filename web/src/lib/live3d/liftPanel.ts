/*
 * W3: the floor-selection panel of the lift car, as pure layout (canvas pixels, no drawing). Only the home's own floor is live (the lift is private to it);
 * every other button is decorative and says so. Nothing is invented: the numbers are the register's floors for the tower when the page passes them
 * (`levels`), otherwise only the home's own button is drawn.
 */
export interface PanelButton { n: number | null; kind: "floor" | "door"; live: boolean; cx: number; cy: number; r: number; label: string }
export interface PanelLayout { w: number; h: number; buttons: PanelButton[]; live: PanelButton | null; cols: number }

export const PANEL_W = 512, PANEL_H = 1024, PANEL_TOP = 210, PANEL_COLS = 5, PANEL_MAX = 30;

/** At most PANEL_MAX floors, highest at the top, always including the live floor. */
export function panelFloors(levels: number[] | undefined, floor: number | null): number[] {
  const set = new Set<number>((levels ?? []).filter((n) => Number.isFinite(n) && n >= 1));
  if (floor !== null) set.add(floor);
  let all = [...set].sort((a, b) => b - a);
  if (all.length > PANEL_MAX) {
    const i = floor === null ? 0 : all.indexOf(floor), start = Math.max(0, Math.min(all.length - PANEL_MAX, i - Math.floor(PANEL_MAX / 2)));
    all = all.slice(start, start + PANEL_MAX);
  }
  return all;
}

export function layoutPanel(levels: number[] | undefined, floor: number | null): PanelLayout {
  const floors = panelFloors(levels, floor), buttons: PanelButton[] = [];
  if (floors.length > 1) {
    const rows = Math.ceil(floors.length / PANEL_COLS), pitchY = Math.min(120, (PANEL_H - PANEL_TOP - 90) / rows), pitchX = 82, x0 = (PANEL_W - pitchX * (PANEL_COLS - 1)) / 2;
    floors.forEach((n, i) => { const r = Math.floor(i / PANEL_COLS), c = i % PANEL_COLS; buttons.push({ n, kind: "floor", live: n === floor, cx: x0 + c * pitchX, cy: PANEL_TOP + 32 + r * pitchY, r: 30, label: String(n) }); });
  } else if (floor !== null) {
    buttons.push({ n: floor, kind: "floor", live: true, cx: PANEL_W / 2, cy: 400, r: 74, label: String(floor) });
  }
  buttons.push({ n: null, kind: "door", live: false, cx: PANEL_W / 2 - 70, cy: PANEL_H - 150, r: 26, label: "◀▶" }, { n: null, kind: "door", live: false, cx: PANEL_W / 2 + 70, cy: PANEL_H - 150, r: 26, label: "▶◀" });
  return { w: PANEL_W, h: PANEL_H, buttons, live: buttons.find((b) => b.live) ?? null, cols: PANEL_COLS };
}
