#!/usr/bin/env node
/*
 * Reproducible buyer build: `npm run build:release`. Local only.
 *
 *   1. checks Node against .nvmrc and the staged assets against release/assets.manifest.json (a missing file stops the build)
 *   2. builds the static export into out-release/ with every release flag set explicitly (a flag left unset would fall back to a code default)
 *   3. removes unused media (developer, retired and, unless duplex is on, duplex media) from the export, never from public/
 *   4. restores web/tsconfig.json, which `next build` rewrites
 *
 * Flags (all explicit; override from the shell only on purpose):
 *   NEXT_PUBLIC_AMAYA_WALK_DEFAULT=1   film-scrubbed panorama walk is the default walkthrough (decision U-2; =0 selects the classic explorer)
 *   NEXT_PUBLIC_AMAYA_EXTERIOR_PLAYER=0  experimental exterior frame player stays off (its frame field is not staged)
 *   NEXT_PUBLIC_AMAYA_PLAN_AERIAL=0    the plan opens at once, with no camera rise
 *   NEXT_PUBLIC_AMAYA_DUPLEX_TOUR=0    unapproved duplex walkthroughs hidden (decision O-4); =1 includes them and their media
 *   NEXT_PUBLIC_AMAYA_LIVE3D_BUTTON=1  live 3D (prototype) is the desktop walkthrough (owner decision 2026-12-08); the panorama offers "Walk in 3D" as the way back. Phones keep the panorama
 *   NEXT_PUBLIC_AMAYA_SOUND=1          the Sound control and the recorded walk audio (public/live3d/audio, built by scripts/build-audio-bank.py from the owner-approved CC0 recordings); off until the visitor presses it
 *   NEXT_PUBLIC_AMAYA_INDEXING=0       noindex until the owner approves public indexing
 *   NEXT_PUBLIC_AMAYA_SITE_URL=        public address for canonical / Open Graph / sitemap, empty until one exists
 * AMAYA_DEV_PAGES is never set here, so no developer route, hook or parameter exists in the output.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { live3dVersion } from "./live3d-version.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = process.env.AMAYA_DIST ?? "out-release";
const env = {
  ...process.env,
  NEXT_TELEMETRY_DISABLED: "1",
  AMAYA_DIST: DIST,
  NEXT_PUBLIC_AMAYA_WALK_DEFAULT: process.env.NEXT_PUBLIC_AMAYA_WALK_DEFAULT ?? "1",
  NEXT_PUBLIC_AMAYA_EXTERIOR_PLAYER: process.env.NEXT_PUBLIC_AMAYA_EXTERIOR_PLAYER ?? "0",
  NEXT_PUBLIC_AMAYA_PLAN_AERIAL: process.env.NEXT_PUBLIC_AMAYA_PLAN_AERIAL ?? "0",
  NEXT_PUBLIC_AMAYA_DUPLEX_TOUR: process.env.NEXT_PUBLIC_AMAYA_DUPLEX_TOUR ?? "0",
  NEXT_PUBLIC_AMAYA_LIVE3D_BUTTON: process.env.NEXT_PUBLIC_AMAYA_LIVE3D_BUTTON ?? "1",
  NEXT_PUBLIC_AMAYA_SOUND: process.env.NEXT_PUBLIC_AMAYA_SOUND ?? "1",
  NEXT_PUBLIC_AMAYA_INDEXING: process.env.NEXT_PUBLIC_AMAYA_INDEXING ?? "0",
  NEXT_PUBLIC_AMAYA_SITE_URL: process.env.NEXT_PUBLIC_AMAYA_SITE_URL ?? "",
};
delete env.AMAYA_DEV_PAGES;
delete env.NEXT_PUBLIC_AMAYA_PROVISIONAL;   // the generated placeholder sounds never ship
const duplex = env.NEXT_PUBLIC_AMAYA_DUPLEX_TOUR === "1";
// The live walk's files go into a folder named after their content, so the host may cache them as immutable (docs: CACHING.md).
const live3d = live3dVersion(join(WEB, "public", "live3d"));
env.NEXT_PUBLIC_AMAYA_LIVE3D_BASE = `/live3d/${live3d}/`;

const want = readFileSync(join(WEB, ".nvmrc"), "utf8").trim().replace(/^v/, "");
if (process.versions.node !== want && !process.env.AMAYA_ALLOW_NODE_MISMATCH) {
  console.error(`Node ${process.versions.node} is running, .nvmrc pins ${want}. Use the pinned version, or set AMAYA_ALLOW_NODE_MISMATCH=1 to build anyway (the build is then not the reproducible one).`);
  process.exit(1);
}
const step = (label, cmd, args) => {
  console.log(`\n== ${label}`);
  const r = spawnSync(cmd, args, { cwd: WEB, env, stdio: "inherit" });
  if (r.status !== 0) { restore(); console.error(`\nbuild:release stopped at: ${label}`); process.exit(r.status ?? 1); }
};
const tsconfig = readFileSync(join(WEB, "tsconfig.json"), "utf8");
const restore = () => writeFileSync(join(WEB, "tsconfig.json"), tsconfig);

step("verify staged assets", "node", ["scripts/release.mjs", "verify", "--fast", ...(duplex ? ["--duplex"] : [])]);
rmSync(join(WEB, DIST), { recursive: true, force: true });
step("next build (static export)", "npx", ["next", "build"]);
restore();
step("prune unused media from the export", "node", ["scripts/release.mjs", "prune", "--dist", DIST, ...(duplex ? ["--duplex"] : [])]);
const l3 = join(WEB, DIST, "live3d");
renameSync(l3, `${l3}.tmp`);
mkdirSync(l3);
renameSync(`${l3}.tmp`, join(l3, live3d));
console.log(`\nlive 3D files: /live3d/${live3d}/`);
console.log(`\nbuild:release done: web/${DIST}/ (flags: walk=${env.NEXT_PUBLIC_AMAYA_WALK_DEFAULT} duplex=${env.NEXT_PUBLIC_AMAYA_DUPLEX_TOUR} live3d=${env.NEXT_PUBLIC_AMAYA_LIVE3D_BUTTON} indexing=${env.NEXT_PUBLIC_AMAYA_INDEXING})`);
