/*
 * Buyer-facing media per home type, read from public/data/amaya_units.json (`media_by_type`). Data only: a slot is null until a real
 * asset exists. Nothing here invents a plan, an area, a walkthrough or an interior. Adding a measured plan later is a data change.
 */

export type MediaSlot = "official_sheet" | "plan" | "interior" | "walkthrough";
const SLOTS: readonly MediaSlot[] = ["official_sheet", "plan", "interior", "walkthrough"];
/** How a slot reads in a sentence, and whether it is plural ("Measured plan and interiors ... are being prepared."). */
const PHRASE: Record<MediaSlot, { text: string; plural: boolean }> = {
  official_sheet: { text: "official sales plan", plural: false },
  plan: { text: "measured plan", plural: false },
  interior: { text: "interiors", plural: true },
  walkthrough: { text: "walkthrough", plural: false },
};

export interface TypeMedia {
  /** Plural name of the home type for buyer sentences, e.g. "Sky Villas". */
  label: string | null;
  official_sheet: string | null;
  plan: string | null;
  interior: string | null;
  walkthrough: string | null;
  /** Slots the buyer is told are being prepared (used only while that slot has no asset). */
  preparing: MediaSlot[];
}
export type TypeMediaMap = Record<string, TypeMedia>;

const EMPTY: TypeMedia = { label: null, official_sheet: null, plan: null, interior: null, walkthrough: null, preparing: [] };

/** Only same-origin paths of plain characters are accepted (no URLs, no traversal). */
export const safeAssetPath = (x: unknown): string | null => (typeof x === "string" && /^\/[A-Za-z0-9/_.-]+$/.test(x) && !x.includes("..") ? x : null);

export function readTypeMedia(raw: unknown): TypeMediaMap {
  const out: TypeMediaMap = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [type, v] of Object.entries(raw as Record<string, unknown>)) {
    if (type.startsWith("_") || !v || typeof v !== "object") continue;
    const r = v as Record<string, unknown>;
    const preparing = Array.isArray(r.preparing) ? r.preparing.filter((s): s is MediaSlot => (SLOTS as readonly string[]).includes(s as string)) : [];
    out[type] = {
      label: typeof r.label_plural === "string" ? r.label_plural : null,
      official_sheet: safeAssetPath(r.official_sheet),
      plan: safeAssetPath(r.plan),
      interior: safeAssetPath(r.interior),
      walkthrough: safeAssetPath(r.walkthrough),
      preparing,
    };
  }
  return out;
}

export const mediaFor = (map: TypeMediaMap, type: string): TypeMedia => map[type] ?? EMPTY;

/**
 * The buyer's line for what is not yet available, from the data's `preparing` list. Only slots with no asset are named.
 * Example: "Measured plan and interiors for the Sky Villas are being prepared." Null when nothing is missing or no label is given.
 */
export function preparingLine(m: TypeMedia): string | null {
  const missing = m.preparing.filter((s) => (s === "plan" && !m.plan) || (s === "interior" && !m.interior) || (s === "walkthrough" && !m.walkthrough) || (s === "official_sheet" && !m.official_sheet));
  if (!missing.length || !m.label) return null;
  const names = missing.map((s) => PHRASE[s].text);
  const list = names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const plural = names.length > 1 || PHRASE[missing[0]!].plural;
  return `${list.charAt(0).toUpperCase()}${list.slice(1)} for the ${m.label} ${plural ? "are" : "is"} being prepared.`;
}
