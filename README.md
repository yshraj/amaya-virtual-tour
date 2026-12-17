# AMAYA

Buyer-facing web experience for the AMAYA towers (SG Highway, Gota): pick a tower, a floor and a home on pre-rendered stills, open the plan, then walk the home in live 3D (desktop) or the panorama walkthrough (phones). A static Next.js export; everything runs locally and nothing is uploaded or deployed (see `CLAUDE.md`).

## Layout

| Path | Contents |
|---|---|
| `web/` | The app (`src/`), unit and Playwright tests (`tests/`), build and release scripts (`scripts/`), release manifest (`release/`) |
| `web/public/` | Static assets. Only data, the four live-3D binaries and small files are in git; the 2,071 production media files are staged outside git (see below) |
| `visual-test/` | Blender and bake pipeline scripts that produce the assets (no outputs are kept) |
| `docs/` | Current specifications (`amaya-master-plan/`), tour shell data used by unit tests (`amaya-interior-v2/shell/`), flicker measurements (`evidence/`), and the one audit report `AUDIT_REPORT.md` |

## Setup

Node from `web/.nvmrc` (26.13.1), then `cd web && npm ci`.

## Tests (run from `web/`)

| Command | What it runs | Time |
|---|---|---|
| `npm test` | Vitest unit tests (data layer, camera maths, live-3D geometry, flicker trim) | about 3 s |
| `npm run test:smoke` | Playwright smoke suite on the test-hooks build `out-test`: app load, building and home selection, plan, lift and apartment entry, room chips, doors, balcony, time of day, keyboard, phone layout, flicker regression | about 5 min |
| `npm run test:buyer` | 6 checks of the buyer build in `out/` (noindex, no developer hooks, duplex hidden) | 10 s |
| `npm run test:extended` | Optional deeper checks: full live-walk and audio, plans, V1 journeys, story and window views, accessibility, laptop and phone layouts, settled chip poses | 15 to 25 min |
| `npm run check` | typecheck, unit, build:test, smoke, build, buyer | about 7 min |

`npm run build:test` builds the test-hooks export (`out-test`, developer hooks on); `npm run build` builds the standard export (`out`). Playwright needs Google Chrome. Smoke and extended need the staged media (below); they fail with the missing file named when it is absent. Failure artefacts go to `web/test-results/` (git-ignored).

The flicker regression is `tests/e2e/smoke/zfight.spec.ts` (depth ties and micro-jitter on the vestibule column and Bedroom 1 walls). Survey tools for deeper flicker work: `web/scripts/flicker/` (see `docs/AUDIT_REPORT.md`).

## Release

```
cd web
node scripts/release.mjs restore <backup-folder>   # copies the staged media into web/public (folder holds public/...)
npm run release:verify                             # checks all 2,071 required files by size and sha-256
npm run build:release                              # writes out-release/
```

`docs/amaya-master-plan/RELEASE_RUNBOOK.md` has the full procedure. Current media status is in `docs/AUDIT_REPORT.md`.

## Credits and licences

Asset credits: `web/public/data/credits.json` (shown in the in-app Credits dialog) and `web/public/live3d/audio/CREDITS.txt`. MapLibre licence: `web/public/vendor/maplibre-gl-LICENSE.txt`.
