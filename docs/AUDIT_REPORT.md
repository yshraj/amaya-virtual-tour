# AMAYA audit report (final, 2026-12-15)

Single consolidated report. It replaces the earlier audit, implementation, flicker and phase reports, which are in git history (commit `84cfbe0` and earlier).

## Status

| Item | State |
|---|---|
| Branch | `main` is the only local branch. `84cfbe0` (flicker pass 2) and all earlier fixes are ancestors of `main`. The only other ref is tags (`archive/wp-p7-b2`, `backup/main-tree-pre-night3`, `p7-final`, `redesign-baseline-2026-12-04`), kept. No remote is configured. Nothing was pushed or deployed. |
| Flicker fixes | Kept unchanged: `src/lib/live3d/dedupe.ts` and the ceiling and sheet fixes. Regression test `tests/e2e/smoke/zfight.spec.ts` passes (section 3). |
| Default verification (`npm run check`) | typecheck clean, 774 unit tests pass, 76 smoke tests pass (24 skipped by project guard), 6 buyer-build tests pass. 6 min 09 s in total. |
| Release build | **Not achieved.** `npm run build:release` stops at media verification: 2,070 of the 2,071 required files are present and match their sha-256; `media/tour2/simplex/shell.json` exists only in an older version. See section 4. |

## 1. Flicker fixes (preserved)


Two passes. Pass 1 (2026-12-14, commit `9cc7cf0`) fixed z-fighting between separate meshes. Pass 2 (2026-12-15, this commit) fixed z-fighting inside single meshes,
which pass 1's test could not see. Everything below was measured in desktop Chrome (headless, ANGLE/Metal, 1440x900, DPR 1) on the test-hooks build of the same code.

## How flicker was measured
- **Depth ties between meshes** (`viewer.depthTies()`, `scripts/flicker/ties.mjs`): each view drawn twice with flat per-surface IDs in opposite draw orders. Since pass 2 it also
  draws every mesh with its triangle order reversed, which finds copies of a face *inside one mesh* ("intra-mesh" pixels).
- **Micro-jitter** (new, `scripts/flicker/micro.mjs`): the camera is moved by amounts too small to move the picture (0.0005 deg turns, 0.1 mm steps). A pixel whose colour still
  changes by more than 6 levels is flicker. Each pixel is classed as *edge* (next to a step of more than 12 levels in the still picture: anti-aliasing coverage of a silhouette)
  or *interior* (inside a smooth area: z-fighting or unstable shading), and put down to the surface under it.
- Both surveys: 11 nav nodes x 12 headings x 3 pitches = 396 views. Results are written per view to a `.jsonl` checkpoint, so a crashed browser loses one view and a rerun resumes
  (`lib.mjs checkpoint()`); a browser disconnect, page crash or page close stops the run at once with the last page messages (`lib.mjs` watchdog). The pass-1 runs that died
  silently were stopped by the Mac going to sleep; long runs now go under `caffeinate`.

## Root causes and fixes
1. **Pass 1, vestibule ceiling** (`ceilingFix.ts`): the leftover piece of the stray board lay on the vestibule ceiling plane. Kept only where no existing face covers it.
2. **Pass 1, en-suite wall above the wardrobe** (`sheetFix.ts`): the wall patch ran the full height over the existing lintel. Cut at the lintel.
3. **Pass 2, copies of one face inside one mesh** (`dedupe.ts trimCoveredByLater`, called from `viewer.ts`): the shell's walls, ceilings and stone were modelled as overlapping
   boxes, so meshes such as `b1_head_s` (plaster), `bal_soffit` (ceiling paint) and `b2_tbl` (travertine) hold two or more faces on the same plane, triangulated differently and
   carrying different light-map texels. Their depths differ only by rounding, so the copy that shows changed from frame to frame: shimmering bands and lines on the vestibule
   column, the Bedroom 1 walls, the Toilet 2 door reveal and the arrival-court marble panel. The fix keeps the copy that already shows (the nearer one, or the later-drawn one on
   an exact tie) and cuts every other copy back to what it leaves uncovered; the pieces get all attributes (uv, light-map uv, normals) interpolated from the original triangle.
   Only `plaster`, `ceiling_paint` and `travertine` meshes not shared with another mesh are trimmed, after the existing sheet/ceiling fixes. At load: 421 faces trimmed, 561 dropped,
   about 50 ms. A first version kept the later-drawn copy always; it changed the Bedroom 1 light tray edge (a copy 1-2 mm proud was hidden). That was found in the before/after
   screenshots and fixed by the nearer-copy rule.
4. **Not a cause** (investigated and dropped): closing the 2-6 mm bevel grooves where boxes butt (`seams.ts` prototype, removed): the line blinking on the vestibule column was the
   duplicate-face tie above, not the groove.

## Evidence (396 views each; `docs/evidence/surveys-2026-12-15.json`, pass 1 in `docs/evidence/ties-*.json`)
| Measure | Before pass 2 (`?fx=notrim`, same build) | After |
|---|---|---|
| Intra-mesh tie px, all | 4,822,687 | 72,828 |
| `b1_head_s` plaster (walls) | 4,611,301 | 70,312 |
| `b2_tbl` travertine | 166,230 | 94 |
| `bal_soffit` ceiling | 44,184 | 1,451 |
| Visible tie px between meshes | 326 | 331 |
| Micro-jitter flicker px, all | 2,247,976 | 1,792,399 (140,895 interior) |
| micro, `b1_head_s` plaster | 526,730 | 234,673 (15,990 interior) |
| micro, vestibule mirror (reflects the walls) | 79,331 | 15,435 |
| micro, travertine | 111,940 | 81,924 |

Focus areas:
- **Vestibule column** (S1, yaw 255): micro wall flicker 17,016 px → under 4,000 (regression test); the contrast of the blinking column line in a slow pan went from 22-37 levels to about 5.
- **Bedroom 1 walls and ceiling** (S9): remaining flicker is on edges and the sheer folds; the light tray looks as before.
- **Toilet 2 door frame** (S8, yaw 225): the reveal showed blocky patches without the fix, now a clean surface; micro shows only edge pixels.
- **Arrival-court marble panel** (S0, yaw 180): interior flicker 6,631 px → 50.

Visual regressions: static canvas captures at every node (8 headings x 3 pitches) were compared with `?fx=notrim`. Every difference was inspected; all are the removal of
duplicate-copy patches (Toilet 2 reveal, vestibule column return, Bedroom 1 column, living-room column top). Nothing else moved.

## What remains (checked, judged not noticeable)
- **Edge anti-aliasing**: 92 % of the remaining micro-jitter pixels are on edges: slat gaps of the fluted TV wall (`door_entry|walnut_vx`, 391k, the largest single item), wardrobe
  and door edges, curtain folds, window mullions. A 0.0005 deg move flips one MSAA sample at a silhouette; in normal motion the edge moves anyway. Same at DPR 2. Inspected on images.
- **"Interior" remainder** (141k across 396 views, under 1 % of a frame per view on average): low-contrast face boundaries that my 12-level edge test does not count as edges (a
  1-px seam between two wall faces whose baked light differs by a few levels; the balcony deck edge seen through the glass balustrade; sheer folds seen from inside the curtain).
  Inspected on the worst views: thin lines, not patches.
- **Ties between meshes**: 331 visible px over 396 views, at most a few px in any view.
- Not trimmed on purpose: wood and furniture materials (`walnut_vx` door leaves are cut from the shell after load and the cut finds their faces), intra-mesh ties there are
  410 px in 2 views.

## Walkthrough recording
`scripts/flicker/walkvideo.mjs`: walks S1 → S3 → S4 → S6 (balcony) → S4 → S5 → S10 → S5 → S3 → S1 → S9 → S1 → S7 → S8 → S7 → S1 → S0 with real path following through the
doors, a full look-round plus a ceiling and floor sweep at every stop, then opens and closes the Bedroom 1 door. Recorded twice (fix on, `?fx=notrim`), 199 s each, not committed
(videos not kept). Contact sheets of the footage show no flashes, popping textures or unstable shadows. The frame-to-frame pop metric is dominated by
camera motion at walking speed (look-round at 1.2 deg per frame), so it only compares the two runs: the vestibule stops are 7-10 % lower with the fix, the others equal.
Performance: 60 fps, 109 draw calls. Page messages during the walk: none.

## 2. Test suite audit

Before: 603 Playwright tests in 88 spec files plus 76 unit files. The last full desktop run took 53 minutes with 4 workers, 194 failures and 88 tests not run, 193 of the failures identical on the earlier commit (missing media). After restoring 2,070 media files from a backup (section 4) the picture changed: tests that had failed for missing media pass. The audit therefore judged each spec on whether it protects something that matters now, not on whether it failed.

### Kept: unit tests (`web/tests/unit`, `npm test`, about 3 s)

Data layer, selection and camera maths, plan rooms and labels, store, sun, contact, live 3D collision, routes, chip walks, doors, lift timeline, balcony column, `dedupe.ts` trim (4 tests), walk bridge and journey beats. All pass without a browser. Removed: `p7/motion-analysis.test.ts` (tested helpers of the deleted P7 QA harness) and `live/views-manifest.test.ts` (permanently skipped: its input, the exterior frame field, is not in the repository).

### Kept: Playwright smoke suite (`tests/e2e/smoke`, `npm run test:smoke`, desktop and phone projects)

| Spec | Protects | Class |
|---|---|---|
| `smoke.spec.ts` | App loads locally, no external requests, self-hosted fonts | Essential |
| `hero.spec.ts` | Building and home selection from the panel and from the image, deep links, excluded homes, view switching, axe | Essential |
| `buyer-flow.spec.ts` | Whole buyer journey: tower, floor, home, plan, step inside, back out, no console errors (no longer writes screenshots or video into `docs/`) | Essential |
| `arrival.spec.ts` | Opening arrival plays, a key press finishes it, deep links skip it | Essential |
| `lift.spec.ts` | Lift ride and skip, apartment entry, first chip walk through the main door, door interactions (E key feedback), Bedroom 2 geometry, texture lifecycle warnings | Essential |
| `rooms.spec.ts` (new) | Room chips to living room, balcony and Bedroom 1, W key walks, no console errors | Essential (balcony, room navigation, keyboard) |
| `time-of-day.spec.ts` (new, from `next.spec.ts`) | Day, Sunset, Night presets, night labelled illustrative | Essential (time of day) |
| `ux-back.spec.ts` | Escape and Back go to the parent at every level | Regression |
| `walk-a11y-layout.spec.ts` | Tab order, arrow keys in the walk, walk overlays do not overlap | Regression (keyboard, responsive) |
| `ux-phone.spec.ts`, `live-default-phone.spec.ts` | Phone layout, 44 px targets, panorama on phones | Essential (responsive) |
| `zfight.spec.ts` | Depth ties and micro-jitter on the vestibule column, Bedroom 1 walls, en-suite wall and vestibule ceiling | Regression (flicker) |

### Kept: extended suite (`tests/e2e/extended`, `npm run test:extended`, optional, 15 to 25 min)

`live-walk` (23 tests: live 3D entry, exit, Back and Forward, fallbacks, tooltips), `live-audio`, `lift-poses` (settled chip poses, 2 min), `plans`, `v1` (four sides, location, lens push, enquiry, credits), `next` (story, window views, panorama walkthrough), `polish-rapid`, `ux-selection`, `ux-walkthrough` (simplex), `ux-x1` (overflow, enquiry dialog, dock touch targets). Desktop and laptop projects pass completely; the phone project passes on the rest after the three obsolete tests below were removed. `tests/e2e/buyer` (`npm run test:buyer`, 6 tests) checks the standard export in `out/`.

### Removed, with reasons

| Removed | Reason |
|---|---|
| `p7/` (23 specs, 10 helper files) | P7 QA harness: budget, motion and controls calibration, scrub stress, fling probes, frame and luma analysis. Calibration and measurement runs that write evidence into `docs/`, not product assertions. Redundant with smoke. |
| `p8/` (all but `buyer-flow`, `walk-a11y-layout`, `live-walk`, `live-audio`; 30 specs) | Review, showcase, screenshot and recording specs (`redesign-*`, `sprint*`, `exterior-*`, `*-review`, `w5-w6-showcase`, `ui-states`) that produced evidence images; exterior frame-field player specs for a feature that is off in buyer builds. |
| `c3-back-ladder`, `transitions` (929 lines), `stress`, `camera`, `continuity`, `leaks`, `topsky`, `drawing`, `registration`, `location-phone` | Long exhaustive or measurement scenarios (20 Back journeys at 10 to 15 s each, 15 stress cases, transition timing tables, 30-walk leak runs) that repeat what the smoke journeys and `ux-back` assert. They depend on exterior orbit and fly clips and timing budgets and were the main source of multi-hour runs. |
| `tour2`, `tour2-clips`, `tour2-duplex`, `tour2-evening` | Classic room-list panorama explorer, stair clips and evening variants. Not the default on any device now (the scroll walk and live 3D are). Duplex tours are unapproved and hidden in buyer builds, and their 1,999 media files are not in the required set. |
| `ux-walkthrough` duplex tests (3), `ux-x1` D4 marker tests (5) | Need duplex media, not shipped. |
| `live/views.spec.ts` | Exterior frame-field player, skipped by design in every build. |
| `p8/live-walk` slow-device test | Needs a real low frame rate in headless Chrome; fails the same on `9cc7cf0`. The detector is covered by `tests/unit/live3d/perf.test.ts`. |
| `ux-phone` walkthrough room-list test, `ux-x1` touch-target, panel-over-context and story-link tests, `ux-back` 3 `test.fixme` placeholders | Target UI that no longer exists (`.tour-rooms-toggle` of the classic explorer, `.ctx` context row, `.st-top` story header) or are empty placeholders. |

No assertion was loosened in any kept test. The only kept-test edits were: `buyer-flow` no longer writes screenshots and video, `ux-walkthrough` no longer writes screenshots, `phone-views.openStory` matches the Story button exactly (a new "Present the story" menu item made the old locator ambiguous), and live specs skip the phone project (live 3D is desktop only).

## 3. Verification results (2026-12-15, Node 26, Chrome, macOS)

| Check | Result | Duration |
|---|---|---|
| `npm run typecheck` | clean | seconds |
| `npm test` | 74 files, 774 tests passed | 2.4 s |
| `npm run build:test` (test hooks) | OK | about 10 s |
| `npm run test:smoke` | 76 passed, 24 skipped (project guards), 0 failed | 5 min 40 s |
| `npm run build` (standard) | OK | about 10 s |
| `npm run test:buyer` | 6 passed | 9 s |
| **`npm run check` total** | **all pass** | **6 min 09 s** |
| `npm run test:extended`, desktop and laptop | 0 failures (two runs, ux-x1 trimmed afterwards and rerun on phone: 7 passed) | desktop+laptop run about 30 min, phone about 2 min |

Flicker regression (`zfight.spec.ts`, desktop): both tests pass: no visible depth ties at the five views of the vestibule ceiling and en-suite wall, and micro-jitter on the vestibule column and Bedroom 1 walls below the 4,000 px limits (17,016 px without the fix). The evidence for the vestibule column, Bedroom 1 walls and ceiling, Toilet 2 door frame and arrival-court marble panel is the survey in section 1 (`docs/evidence/surveys-2026-12-15.json`). Geometry, materials, lighting and interactions were not touched in this cleanup.

Console and page errors: `buyer-flow` and `rooms` assert none and pass. Typecheck covers imports.

## 4. Missing media

The earlier search (previous report) did not find the backup. It was in `~/finley-re-portable.zip` (874 MB, dated 2026-12-08, git-ignored `*.zip`). Its `web/public` holds 4,170 of the 4,171 manifest files with the manifest's sizes. The 2,071 `core` files were extracted and restored with `node scripts/release.mjs restore`: **2,070 match size and sha-256**.

**One file is missing in its current version:** `media/tour2/simplex/shell.json`. The zip has an older 14,112-byte version; the manifest requires 14,168 bytes (sha-256 `b21467db...`). No other copy exists on this machine (searched `docs`, `.agents`, `visual-test`, the git bundle in `~/finley-backup-2026-12-14` holds git history only). It was not recreated or edited. `release:verify` and `build:release` fail on it, and no successful release build is claimed.

To finish the release: put the current `media/tour2/simplex/shell.json` (14,168 bytes) into the restore folder, then:

```
cd web
node scripts/release.mjs restore ~/amaya-media-restore   # folder with public/media/... and public/renders/...
npm run release:verify
npm run build:release
```

`~/amaya-media-restore` (outside the repository, 253 MB) holds the 2,071 restored core files, including the older `shell.json` which must be replaced. The 1,999 `duplex` files (not required for the buyer build) remain only in the zip. The repository holds no media: restoring them adds 253 MB, which with `.git` (322 MB) exceeds the 500 MB limit, so they are kept outside and `web/public/media` and `web/public/renders` are empty in the committed state. Smoke and extended tests need them: run the restore command first.

## 5. Repository cleanup

Removed: `docs/amaya-exec-p7/` and `docs/amaya-p8/` (untracked, 52 MB: 204 screenshots, 36 JSON files, 8 videos written by the removed review and journey specs; no reports or specs in them), every other phase, audit, research, roadmap, handover, log and evidence folder under `docs/` (still in git history), `AMAYA_PIPELINE.md`, `PROJECT_DEVELOPMENT_PIPELINE.md`, `kit/` (offline demo kit), `.agents/tasks` (flicker videos and report, merged here), `web/README.md` (out of date, replaced by the root README), `web/.c1-*.log`, `web/d5-*`, `web/e1-shots`, `web/out-hooks`, `web/test-results`, `scripts/dev`, `scripts/sprint`, probe, planner, shoot, perf and one-off flicker scripts, v1 and audit build scripts in `package.json`.

Kept: application source, `visual-test/` asset pipeline scripts, `web/scripts` (build, release, serve, audio bank, loader plan, media manifest, `flicker/` survey tools), `docs/amaya-master-plan` (architecture, ID conventions, asset reuse policy, decisions, owner decisions, release runbook), `docs/amaya-interior-v2/shell` (read by unit tests), `docs/evidence` (flicker measurements), `.claude` and `.agents/skills` (agent tooling), `CLAUDE.md`. Dependencies: none removed; `@gltf-transform/cli` is used by the model bake tools in `visual-test/phase8/live3d/tools`.

Repository size and Git state are given in the final summary of the commit.
