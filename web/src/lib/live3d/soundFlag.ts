/*
 * Sound (owner decision, pass 5: recorded audio is part of the walk).
 *  - SOUND_UI: the Sound switch and volume are in every build, including `next dev` and test builds, unless it is made with NEXT_PUBLIC_AMAYA_SOUND=0. (It used to need =1,
 *    so a build without that variable silently had no Sound control and the walk was mute.) Sound itself stays off until the visitor presses the switch.
 *  - PROVISIONAL_OK: the code-generated placeholder sounds play only in a build made with NEXT_PUBLIC_AMAYA_PROVISIONAL=1 (developer checks of the engine); the release never sets it.
 */
export const SOUND_UI = process.env.NEXT_PUBLIC_AMAYA_SOUND !== "0";
export const PROVISIONAL_OK = process.env.NEXT_PUBLIC_AMAYA_PROVISIONAL === "1";
