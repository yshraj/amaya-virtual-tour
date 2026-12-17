/*
 * Buyer-route switch for the exterior player (/live/views). OFF by default: buyers still get the hero on /.
 * Flipping it is a one-line change per integration point (see docs/amaya-p8/EXTERIOR_PAUSE_WORK_2026-12-02.md, section "Buyer route").
 * The field itself is staged only into dev-page builds (visual-test/p8spike/stage_field.sh), so a buyer build with this flag ON
 * also needs the field: that is the owner's decision, not automatic.
 */
export const EXTERIOR_PLAYER_FOR_BUYERS: boolean = process.env.NEXT_PUBLIC_AMAYA_EXTERIOR_PLAYER === "1";

/** The route the buyer hero would link to when the flag is on. */
export const EXTERIOR_PLAYER_PATH = "/live/views/";
