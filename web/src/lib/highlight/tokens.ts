/*
 * P7-B3 selection highlight v2: the token set (03b 3.5, brief P7-B3 "Tokens") and the pure mapping from the parent's
 * per-slot style to the shader's style codes. Pure TypeScript: no DOM, no WebGL, so it is unit-tested in node.
 *
 * The highlight changes only how a chosen home, tower or floor is shown. It never changes which slot is picked (the exact ID
 * pass stays the picker) and never changes which units are selectable (DR-U2: excluded homes get the hatch only).
 */
import { easeInOut } from "@/lib/hero/orbit";

/** Mirrors SlotStyle in components/hero/RegisteredStill.tsx (structurally identical; lib must not import components). */
export type HlStyle = "none" | "hoverTower" | "dim" | "floor" | "floorExcluded" | "hover" | "selected" | "softDim";

/** Style codes written into the per-slot lookup texture. 0 = nothing is drawn. */
export const HL_CODE: Record<HlStyle, number> = {
  none: 0,
  hoverTower: 1,
  dim: 2,
  floor: 3,
  floorExcluded: 4,
  hover: 5,
  selected: 6,
  /** Sprint 1 (C): the homes Find a home is not showing, a lighter dim than the other towers get (a little under half of it). */
  softDim: 7,
};

/** Fill ceiling (03b 3.5: "no fill above 0.15 alpha"). Every fill token is clamped to it. */
export const FILL_CAP = 0.15;

export const HL_TOKENS = {
  /** Hover (mouse) = thin paper rim, no fill (03b 3.5). */
  hoverRimCss: 1,
  hoverRimAlpha: 0.55,
  hoverLift: 0.04,
  /** Selected home = brass rim 1.5 px at 90 %, +12 % lift (gain), no fill. */
  selRimCss: 1.5,
  selRimAlpha: 0.9,
  selLift: 0.12,
  /** Hovered tower with no tower chosen = paper rim on the silhouette. */
  towerHoverRimCss: 1,
  towerHoverRimAlpha: 0.55,
  /** Other towers dimmed: 28 % with a home chosen, 25 % with a tower or floor chosen (03b 3.5 table). */
  dimWithHome: 0.28,
  dimWithTower: 0.25,
  /** Chosen floor: feathered brass band at most 0.12, hairline at the edges. */
  floorFill: 0.12,
  floorRimCss: 1,
  floorRimAlpha: 0.5,
  /** Excluded home: 12 % diagonal hatch instead of a flat grey. */
  hatchAlpha: 0.12,
  hatchPeriodCss: 10,
  hatchWidthCss: 1.5,
  /** Reveal: the rim grows from the pick point outward, 380 to 420 ms (desktop). */
  revealMsDesktop: 400,
  /** Phone: tap answers at once (03b 3.6). */
  revealMsPhone: 250,
  /** Phone rim: 2 device px (03b 3.6). */
  phoneRimDevicePx: 2,
  /** SDF decode: value / 255 * SDF_MAX_PX is the distance to the own slot's edge, in mask px. */
  sdfMaxPx: 8,
} as const;

export type HlMode = "desktop" | "phone";

/** Phone rim width in CSS px for a device pixel ratio (2 device px). Desktop uses the CSS token. */
export function selRimCss(mode: HlMode, dpr: number): number {
  return mode === "phone" ? HL_TOKENS.phoneRimDevicePx / Math.max(1, dpr) : HL_TOKENS.selRimCss;
}

export function revealMs(mode: HlMode): number {
  return mode === "phone" ? HL_TOKENS.revealMsPhone : HL_TOKENS.revealMsDesktop;
}

/** Clamp a fill alpha to the fill ceiling. */
export function clampFill(a: number): number {
  return Math.min(FILL_CAP, Math.max(0, a));
}

/** Eased reveal progress 0..1 for an elapsed time. Reduced motion: the end state at once (no sweep). */
export function revealProgress(elapsedMs: number, mode: HlMode, reduced: boolean): number {
  if (reduced) return 1;
  const t = Math.min(1, Math.max(0, elapsedMs / revealMs(mode)));
  return easeInOut(t);
}

/** Width of the lookup texture: a power of two of at least `slots` (min 16). */
export function lutWidth(slots: number): number {
  let w = 16;
  while (w < slots) w *= 2;
  return w;
}

/**
 * RGBA8 lookup texture: texel s holds the style code of slot s in R. Slots beyond `slots` are 0 (drawn as nothing).
 * `styleOf` is the parent's styleOf (SlotStyle per slot); it is called once per slot, so a hover change costs
 * `slots` calls and no per-pixel work.
 */
export function buildLut(slots: number, styleOf: (s: number) => HlStyle): { width: number; data: Uint8Array } {
  const width = lutWidth(slots);
  const data = new Uint8Array(width * 4);
  for (let s = 0; s < slots; s++) {
    data[s * 4] = HL_CODE[styleOf(s)];
    data[s * 4 + 3] = 255;
  }
  return { width, data };
}

/** Two-byte slot encoding for the pick mask texture (RG8): slot = R + 256 G (slots are below 65536). */
export function slotBytes(slot: Uint16Array): Uint8Array {
  const out = new Uint8Array(slot.length * 2);
  for (let i = 0, p = 0; i < slot.length; i++, p += 2) {
    const s = slot[i] ?? 0;
    out[p] = s & 255;
    out[p + 1] = s >> 8;
  }
  return out;
}
