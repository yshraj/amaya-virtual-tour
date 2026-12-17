/*
 * Types for the camera-transition spec (amaya.camera-transition/1, web/public/data/camera-spec.json). Read by the web planner (planner.ts)
 * and by the offline generator (visual-test/phase7/camera/generate_paths.py). Units: metres, seconds, degrees.
 */
export const SPEC_SCHEMA = "amaya.camera-transition/1" as const;

/** shipped: in the app's graph. to-render: data for the generator, not in the app. disabled: switched off in the app (as available: false was). */
export type EdgeStatus = "shipped" | "to-render" | "disabled";
export type EdgeKind = "turn" | "spur" | "pullup" | "topsky" | "spoke-new" | "turn-retime";
export type ClipDir = "orbit" | "fly";
export type NodeKind = "side" | "gallery" | "sky";

export interface SpecNode {
  id: string;
  /** "L" or "P" orientation set; "*" for the Location node shared by both. */
  set: "L" | "P" | "*";
  kind: NodeKind;
  /** Side nodes: the position on the four-view ring (0 = the hero). */
  stop?: number;
  /** Gallery nodes: the side (stop number) the camera moves out from. */
  hub?: number;
  /** Registry camera id (visual-test/phase4/cameras/camera_registry.json). */
  camera: string;
}

export interface SpecEdge {
  /** Unique key: "<set>:turn:<stop>", "<set>:spur:<gallery>", "<set>:pullup:<stop>", "<set>:topsky", "<set>:top-spoke:<side>", "<set>:turn-retime:<stop>". */
  key: string;
  set: "L" | "P";
  kind: EdgeKind;
  /** Node ids. For a turn: a = side k, b = side k+1. For a spur: a = the hub side, b = the gallery. For a pull-up: b = location. */
  a: string;
  b: string;
  /** turn and pullup edges: the stop number. */
  stop?: number;
  motion: string;
  dir: ClipDir;
  /** Clip base name; the file is /media/<dir>/<clip>_fwd.mp4 and _rev.mp4 (clipNaming). */
  clip: string;
  /** Path frame count (the frames the generator writes). Seconds = frames / fps. */
  frames: number;
  /** Perceptual length, degrees of azimuth-equivalent (docs/amaya-interior-rethink/09 section 5.2). */
  L: number;
  /** Ring legs: listed forwards first so that ties go round the same way as route(). */
  ring?: boolean;
  status: EdgeStatus;
  reason?: string;
  /** turn-retime: the shipped edge key it would replace when switched on. */
  replaces?: string;
}

export interface MotionStyle {
  path: string;
  frames: number;
  ease: string;
  zEase?: string;
  tangentRate?: number;
  altitudeEase?: string;
  lensEase?: string;
  note?: string;
}

export interface Orientation { aspect: string; outRes: [number, number]; stops: string[] }

export interface CameraSpec {
  schema: typeof SPEC_SCHEMA;
  fps: number;
  site: {
    centroid: [number, number, number];
    towerOffsetsY: Record<string, number>;
    towerTopM: number;
    towerTopBasis: string;
    clearanceMarginM: number;
  };
  tokens: {
    clipInOut: { css?: [number, number, number, number]; baked: string; note?: string };
    inOutSoft: { css: [number, number, number, number]; note?: string };
    brakeLinear: { kind: "linear"; note?: string };
    reverseAccel: { css: [number, number, number, number] };
    timingMs: { label: number; cue: number; skip: number; clipFallback: number; dissolveFallback: number; brake: number; mapFade: number; preloadSettled: number };
    timingNote?: string;
  };
  orientations: Record<"L" | "P", Orientation>;
  motionStyles: Record<string, MotionStyle>;
  clipNaming: { template: string; dirFwd: string; dirRev: string; folders: Record<ClipDir, string>; note?: string };
  nodes: SpecNode[];
  edges: SpecEdge[];
  defaults: { flySeconds: number; flyL: number; pullupSeconds: number; ringL: number; note?: string };
  validation?: { note?: string };
  $comment?: string;
}
