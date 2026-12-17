/* Shared move types (P7-A1): were declared in components/hero/OrbitTurn; re-exported there so old imports keep working. */
export interface Rect { left: number; top: number; width: number; height: number }
export type Entry = "blend" | "cut" | "fade";
/**
 * Speed control of a move (planner.ts): the camera carries speed `a` in and `b` out, linear along the clip. The highest playback rate is
 * `cap` in the first half of the clip and `tail` in the second (1 keeps the clip's own ease, so it comes to rest; 16 plays through a view).
 * `L` is the clip's perceptual length.
 */
export interface Drive { L: number; a: number; b: number; cap: number; tail: number; u0?: number }
/** Read and freeze the move (to reverse it from the frame on screen); brake it to rest first. */
export interface TurnControl {
  freeze: () => { t: number; d: number } | null;
  /** Ramp the commanded speed to zero over `ms`; resolves once the camera is at rest. */
  brake: (ms: number) => Promise<void>;
  /** Progress through the clip, 0 to 1, or null before it has a duration. */
  progress: () => number | null;
  /** Stop the clip where it is and dissolve it away (FADE_OUT_MS, about 0.4 s) over the still underneath (WP-T3 fallbacks). */
  dissolve: () => void;
}
