/*
 * WP-U3 (ux/02 §2.7-2.9): buyer names for the walkthrough. One name per room, used by the room list, the dollhouse, the Next line,
 * the markers and the context bar. A viewpoint gets a position only where its room has more than one viewpoint (D2, D3, and the
 * three living and dining viewpoints S2-S4). Walkthrough-only copy is here too.
 */
import type { Tour, TourNode, TourRoom } from "./model";
import { levelIndex } from "./levels";

/** Buyer name of each room (room ids from the tour data; the duplex's rooms carry an L- or U- prefix). */
export const ROOM_NAMES: Record<string, string> = {
  "living-dining": "Living and dining", kitchen: "Kitchen", vestibule: "Vestibule", powder: "Powder", duct: "Duct", toilet: "Toilet",
  "bedroom-1": "Bedroom 1", "bedroom-2": "Bedroom 2", "toilet-2": "Toilet 2", "arrival-court": "Arrival court", "private-lift": "Private lift",
  "bedroom-3": "Bedroom 3", store: "Store", wash: "Wash", "balcony-east": "Balcony", "balcony-south": "South balcony",
  "L-arrival-court": "Arrival court", "L-private-lift": "Private lift", "L-vestibule": "Vestibule", "L-hall": "Hall", "L-powder": "Powder",
  "L-store": "Store", "L-duct": "Duct", "L-kitchen": "Kitchen", "L-wash": "Wash", "L-dining": "Dining",
  "L-double-height-balcony": "Double-height balcony", "L-double-height-living": "Double-height living", "L-bedroom-1": "Bedroom 1",
  "L-toilet-1": "Toilet 1", "L-balcony-south": "South balcony", "L-stair": "Stair",
  "U-arrival-court": "Lift lobby", "U-servant-room": "Servant room", "U-toilet-small": "Small toilet", "U-duct": "Duct", "U-toilet-4": "Toilet 4",
  "U-puja": "Puja", "U-toilet-2": "Toilet 2", "U-bedroom-2": "Bedroom 2", "U-balcony-south": "Upper balcony", "U-bedroom-4": "Bedroom 4",
  "U-toilet-3": "Toilet 3", "U-bedroom-3": "Bedroom 3", "U-hall": "Upper hall", "U-landing": "Upper landing", "U-stair": "Upper stair",
  "U-void": "Void", "U-double-height-balcony-below": "Void",
};

/** Circulation and voids: not listed as rooms of the home when they have no viewpoint. */
const NOT_LISTED = new Set(["L-hall", "U-hall", "U-stair", "U-void", "U-double-height-balcony-below"]);

/** Position of a viewpoint inside a room with several viewpoints (from the shell notes: D2 seating group, D3 living corner). */
export const POSITIONS: Record<string, string> = { D2: "sofa side", D3: "stair side", S2: "living end", S3: "centre", S4: "dining end" };

/** The viewpoint the walkthrough opens on from the plan ("Step inside", decision G-1: the living room, facing its best view). */
export const ENTRY_NODE: Record<string, string> = { simplex: "S2", duplex: "D2" };

/** Old and removed `room=` ids that name a room of the data (the shell's alias notes). A removed room has no viewpoint (G-7). */
export const LEGACY_ROOMS: Record<string, string> = {
  toilet: "toilet", powder: "powder", "balcony-2": "balcony-south",
  "lower-powder": "L-powder", "lower-toilet-1": "L-toilet-1", "lower-balcony": "L-balcony-south",
  "upper-arrival-court": "U-arrival-court", "upper-toilet-3": "U-toilet-3", "upper-toilet-4": "U-toilet-4",
  "upper-servant-room": "U-servant-room", "upper-puja": "U-puja",
};

export const WALK_EXIT_LABEL = "‹ Back to the plan";
export const CHOOSE_ROOM_LABEL = "Choose a room";
export const EVENING_LOADING = "Loading the evening light…";
export const ROOM_LOAD_FAILED = "This room could not be loaded.";
export const NO_VIEWPOINT_SUFFIX = "is not shown from a viewpoint";

/** The buyer name of a room id (falls back to the data's own name). */
export function roomName(tour: Tour, roomId: string): string {
  return ROOM_NAMES[roomId] ?? tour.rooms.find((r: TourRoom) => r.id === roomId)?.name ?? roomId;
}

/** The label of a viewpoint: its room's name, with the position only where the room has more than one viewpoint. */
export function nodeLabel(tour: Tour, node: TourNode): string {
  const name = roomName(tour, node.room);
  const pos = POSITIONS[node.id];
  const count = tour.nodes.filter((n) => n.room === node.room).length;
  return pos && count > 1 ? `${name} · ${pos}` : name;
}

/** Floor index of a room with no viewpoint (the duplex's ids carry L- or U-; the simplex is one level). */
export function roomLevelOf(room: TourRoom, levelOfId: (id: string) => number | undefined): number {
  const fromNode = levelOfId(room.id);
  if (fromNode !== undefined) return fromNode;
  return /^U-/.test(room.id) ? 1 : 0;
}

/** The copy of a room note (G-7 and the unknown room, ux/02 §2.8). `shown` is the viewpoint the walkthrough shows instead. */
export function roomNoteText(tour: Tour, note: "unknown" | "no-viewpoint", roomId: string | undefined, shown: TourNode): string {
  const shownName = roomName(tour, shown.room).toLowerCase();
  if (note === "no-viewpoint" && roomId) return `${roomName(tour, roomId)} ${NO_VIEWPOINT_SUFFIX}. Showing the ${shownName}.`;
  return `That room is not in this walkthrough. Showing the ${shownName}.`;
}

/** The stair marker's label: which way the stair goes (indicative, from the plan's stair arrow). */
export function stairLabel(fromLevel: number, toLevel: number): string {
  return toLevel > fromLevel ? "Stair · up to the upper level" : "Stair · down to the lower level";
}

/** Rooms of a level that have no viewpoint, by buyer name (G-7 note), in data order; circulation and voids are not rooms to list. */
export function notShownNames(tour: Tour, level: number, levels: number): string[] {
  const shown = new Set(tour.nodes.filter((n) => levelIndex(n.level) === level).map((n) => roomName(tour, n.room)));
  const out: string[] = [];
  for (const room of tour.rooms) {
    if (NOT_LISTED.has(room.id) || tour.nodes.some((n) => n.room === room.id)) continue;
    if (levels > 1 && roomLevelOf(room, () => undefined) !== level) continue;
    const name = roomName(tour, room.id);
    if (shown.has(name) || out.includes(name)) continue;
    out.push(name);
  }
  return out;
}
