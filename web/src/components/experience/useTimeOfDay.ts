"use client";

import { type MutableRefObject } from "react";
import type { Intent } from "@/lib/hero/moveEngine";
import type { Shot } from "@/lib/data/useAmaya";
import type { ViewMode } from "@/lib/state/store";

/**
 * N6 time of day (WP-T3, H7). The moves are filmed in Day, so the light preset is held off while a move runs and fades back in at
 * landing (the still's own 600 ms cross-fade). There is no pre-move dim: a press starts its move at once, and a light change made
 * during a move is applied at landing (the light gate reads `todDim`, which is true while the engine is busy).
 */
export function useTimeOfDay(a: { shotRef: MutableRefObject<Shot | undefined>; modeRef: MutableRefObject<ViewMode>; reduceMotion: boolean; busy: MutableRefObject<boolean> }) {
  /** Read at render: the caller re-renders whenever the move state changes, so this follows the engine. */
  const todDim = a.busy.current;
  /** Never takes a press: the move starts straight away (kept for the call site's shape). */
  const dimThen = (_it: Intent, _run: MutableRefObject<(it: Intent) => void>): boolean => false;
  return { todDim, dimThen };
}
