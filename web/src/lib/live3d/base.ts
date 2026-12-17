/*
 * Where the live walk's files are served from. The release build (scripts/build-release.mjs) moves them into a folder named after their content
 * (/live3d/v-<hash>/) and sets this variable to match, so a host may cache them as immutable. Dev and test builds use the plain folder.
 */
export const LIVE3D_BASE: string = process.env.NEXT_PUBLIC_AMAYA_LIVE3D_BASE || "/live3d/";
