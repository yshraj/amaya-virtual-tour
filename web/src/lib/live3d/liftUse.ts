/*
 * W3: what the page says about a door press, as a pure mapping from the decision in doors.ts (planDoorUse) to the feedback kind. Kept apart from viewer.ts so it can be tested.
 */
import type { DoorUseResult } from "./doors";

export type DoorFeedbackKind = "far" | "aside" | "nodoor";

/**
 * `named`: the press named a door (a click on the prompt); `inFront`: for the E key, a door is in front within 4.5 m. A refusal says what the buyer should do:
 * too far -> "far" (move closer); the closed leaf would stand on the walker -> "aside"; a named thing that is not a door that opens -> "nodoor".
 * E with nothing in front says nothing (it is also the turn key). A success has its own feedback ("opening" / "closing") and returns null here.
 */
export function doorFeedbackFor(r: DoorUseResult, ctx: { named: boolean; inFront: boolean }): DoorFeedbackKind | null {
  if (r.ok) return null;
  if (r.reason === "too_far") return ctx.named || ctx.inFront ? "far" : null;
  if (r.reason === "blocked_by_walker") return "aside";
  if (r.reason === "no_door") return ctx.named ? "nodoor" : null;
  return null;
}
