/*
 * P7-C1 walkthrough progress: four chapters (proposal in docs/amaya-phase7-research/06_MINIMAL_UI_REDESIGN.md section 3.1). The grouping
 * is open question O-4 and is not settled; the room names are the simplex walkthrough's names (tours/simplex2.json). Pure, no React.
 */
export interface Chapter { id: string; label: string; rooms: readonly string[] }

export const CHAPTERS: readonly Chapter[] = [
  { id: "arrive", label: "Arrive", rooms: ["Arrival court", "Vestibule"] },
  { id: "living", label: "Living", rooms: ["Living room", "Living and dining", "Dining and kitchen", "Living"] },
  { id: "kitchen", label: "Kitchen and balcony", rooms: ["Kitchen", "Balcony"] },
  { id: "bedrooms", label: "Bedrooms", rooms: ["Bedroom 2", "Toilet 2", "Bedroom 1", "Bedroom 3"] },
];

export type SegmentState = "past" | "current" | "future";

/** The chapter index for a room label. The walkthrough adds " · <position>" to a repeated room's name; the part before it is the room. */
export function chapterIndex(room: string | null): number {
  if (!room) return -1;
  const name = room.split(" · ")[0]!.trim();
  return CHAPTERS.findIndex((c) => c.rooms.includes(name));
}

/** One state per chapter: past before the current one, future after it. An unknown room leaves every chapter in the future. */
export function segmentStates(room: string | null, chapters: readonly Chapter[] = CHAPTERS): SegmentState[] {
  const cur = chapterIndex(room);
  return chapters.map((_, i) => (cur < 0 || i > cur ? "future" : i === cur ? "current" : "past"));
}
