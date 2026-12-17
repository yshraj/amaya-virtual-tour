/*
 * Live 3D walk: is an automatic walk making progress? A pure detector (no DOM, no three.js), tested in node.
 *
 * F-1 (2026-12-07): a route is planned once, at the start. A door leaf that swings onto a walker standing inside its arc can push them to the far side of the
 * open leaf, and the old route then led straight back through it: the walker pressed into the leaf for ever. This reports a stall (no progress for `secs`
 * while the walk is trying to move), so the viewer can plan again from where the walker actually is, and stop after a few tries.
 * Turning in place at the start of a walk is not a stall: only frames where the walk wants to move forward (`want` >= `minWant`) count.
 */
export interface StallCfg { move: number; secs: number; minWant: number }
export const STALL_DEFAULT: StallCfg = { move: 0.12, secs: 0.7, minWant: 0.25 };

export function createStall(cfg: StallCfg = STALL_DEFAULT) {
  let x = 0, y = 0, t = 0;
  return {
    /** A new walk (or a new route) starts here. */
    reset(px: number, py: number) { x = px; y = py; t = 0; },
    /** One frame: the walker is at (px, py), the walk wants `want` (0..1) of forward speed, `dt` seconds passed. True once per stall. */
    step(px: number, py: number, want: number, dt: number): boolean {
      if (want < cfg.minWant || Math.hypot(px - x, py - y) > cfg.move) { x = px; y = py; t = 0; return false; }
      t += dt;
      if (t <= cfg.secs) return false;
      t = 0; x = px; y = py; return true;
    },
  };
}
