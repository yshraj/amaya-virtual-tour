/*
 * How "Open the floor plan" gets to the plan. The buyer asked for a plan; the old route flew the camera up to the aerial view first
 * (3-4 s, then the sheet grew out of the home's outline). The audit measured that wait and found no question it answered, so the plan
 * now opens at once on the current image. Set NEXT_PUBLIC_AMAYA_PLAN_AERIAL=1 at build time to bring the aerial route back (kept for comparison).
 */
export const PLAN_VIA_AERIAL: boolean = process.env.NEXT_PUBLIC_AMAYA_PLAN_AERIAL === "1";
