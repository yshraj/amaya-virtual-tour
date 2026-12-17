/* Types and constants of the walkthrough engine (P7-A1: split out of engine.ts, values unchanged). */
import type * as THREE from "three";
import type { NodeMeta } from "./model";
import type { WalkPath } from "./glide";
import type { Level } from "./tiles";

export interface EngineState { node: string | null; target: string | null; gliding: boolean; mode: "static" | "proxy" | "fade" | "dissolve" | "clip"; ready: boolean; level: Level | null; clip: string | null; poster: string | null; light: Light; evening: boolean;
  /** a request has been waiting for its panorama for 300 ms (a cue, not a freeze) */
  waiting: boolean;
  /** the node that could not be shown (its panorama failed or timed out): the view stays where it is */
  unavailable: string | null }
/** Options of a room request: `fade` forces a cross-fade (the level chip); `source` is logged with the walk. */
export interface WalkOpts { fade?: boolean; source?: string }
export type Light = "day" | "evening";
export const EVENING_FADE_S = 0.4;
/** `probe`: keep the landing frames for the landing probe (test builds only; off for real use, so no read-back happens on a walk). */
export interface EngineOptions { mobile: boolean; onState: (s: EngineState) => void; reducedMotion: () => boolean; /** links that cross-fade instead of gliding ("A>B") */ fadeLinks: Set<string>; probe?: boolean }
export const SPHERE_R = 10, TILE_R = 9.9, BACKSTOP_R = 40, CAM_EYE_DEFAULT = 1.5;
export const MAX_SLOTS = 4;
export const FADE_TILE_S = 0.15, FADE_REFINE_S = 0.25;
export const PREVIEW_W = 192, PREVIEW_H = 108;
export const SLOT_NAMES = ["0", "1", "2", "3"] as const;
export interface Slot { key: string; tex: THREE.Texture; pos: THREE.Vector3; w: number }
export interface NodeAssets { id: string; meta?: NodeMeta; p2k?: THREE.Texture; p4k?: THREE.Texture; busy: Set<string>; loading?: Promise<THREE.Texture> }
export interface TileEntry { tex: THREE.Texture; mesh?: THREE.Mesh; mat?: THREE.MeshBasicMaterial; fadeFrom?: number }
/** A reversal's brake: from arc position s0 along the path (sign = direction of travel), the speed v0 (metres per second) falls to 0 over dur (see brakeOffset). */
export interface Brake { start: number; dur: number; s0: number; sign: number; v0: number }
export interface Walk { target: string; kind: "proxy" | "fade" | "dissolve" | "clip"; start: number; dur: number; from: THREE.Vector3; to: THREE.Vector3; old: Slot[]; incoming: Slot; level: number;
  /** a proxy walk's path (tour xy polyline from the glide's origin to its target, see glide.ts) and the arc positions it runs between (s0 -> s1: a reversal runs s1 = 0) */
  path: WalkPath | null; s0: number; s1: number;
  /** heights of the path ends (the two nodes' camera heights) */
  y0: number; y1: number;
  /** the glide's timing distance (metres): the path length with waypoints, else the link's distance; a reversal keeps the glide's */
  timeDist: number;
  /** lead heading (glide.ts leadHeadingTable), or null: the heading then follows walkTurnAt */
  table: Float64Array | null;
  /** the node the walk left (the key of the last landed node): a request back to it during a proxy glide is a reversal */
  origin: string | null;
  /** heading: `turn` degrees over the walk (from `lon0`), applied from progress `win0`; `turnApplied` is what is on the view so far */
  turn: number; win0: number; turnApplied: number;
  brake: Brake | null }
/** The post-arrival look move: `delta` degrees from `lon0` over POST_TURN_S. */
export interface TurnAnim { lon0: number; delta: number; start: number; dur: number }
/** A request waiting for its panorama: its token, its options, and the timers that cue or give up on it. */
export interface Pending { id: string; token: number; opts: WalkOpts; cue: number; giveUp: number }
