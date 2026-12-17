/*
 * Camera-transition spec, the one source of the clip graph (P7-A2). The JSON is imported statically so the planner stays synchronous and
 * pure. Importing this module validates the spec and throws CameraSpecError if it is broken (a missing node or clip, a bad frame count).
 */
import raw from "../../../public/data/camera-spec.json";
import { clipUrlOf, parseCameraSpec } from "./load";
import type { CameraSpec, EdgeKind, SpecEdge } from "./types";

export * from "./types";
export { CameraSpecError, parseCameraSpec, clipUrlOf } from "./load";

export const CAMERA_SPEC: CameraSpec = parseCameraSpec(raw);

/** The edge record for a set, a kind and its reference: the stop for turn and pull-up, the gallery id for a spur, the side id for top-spoke. */
export function specEdgeFor(set: string, kind: EdgeKind, ref: number | string): SpecEdge | undefined {
  const k = kind === "turn" ? `${set}:turn:${ref}` : kind === "pullup" ? `${set}:pullup:${ref}` : kind === "spur" ? `${set}:spur:${ref}` : undefined;
  return k ? CAMERA_SPEC.edges.find((e) => e.key === k) : undefined;
}

/** Every edge record, by a clip URL (forward and reverse). lengthOf and secondsOf read it, so a URL always has the spec's numbers. */
export const CLIP_INDEX: Map<string, { key: string; status: string; L: number; frames: number; seconds: number }> = (() => {
  const m = new Map<string, { key: string; status: string; L: number; frames: number; seconds: number }>();
  for (const e of CAMERA_SPEC.edges) {
    const rec = { key: e.key, status: e.status, L: e.L, frames: e.frames, seconds: e.frames / CAMERA_SPEC.fps };
    m.set(clipUrlOf(CAMERA_SPEC, e, "fwd"), rec);
    m.set(clipUrlOf(CAMERA_SPEC, e, "rev"), rec);
  }
  return m;
})();

/** Frames per second of every clip (24). */
export const SPEC_FPS = CAMERA_SPEC.fps;
/** The shared motion tokens (09b section 1 and the shipped timings). */
export const TOKENS = CAMERA_SPEC.tokens;
