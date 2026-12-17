# Performance benchmarks

Machine: Apple Silicon Mac, Chrome (real GPU, Metal), 1440x900, dpr 1. "4x"/"6x" = CDP CPU throttle. Production = https://amaya.obliviox.in/ on 2026-12-17. Local = `npm run build:test` served by `scripts/serve-static.mjs` (has the `__liveWalk` hook; same viewer code as production). Single runs unless stated; network variance on production is large (7.4 s and 14.9 s cold in two runs).

## Walkthrough entry (deep link `?tower=A&floor=12&unit=A-1201&view=tour&walk=live`)

| Case | Result |
|---|---|
| Production, cold cache, 1x | stages: rooms 1.8 s, furniture 4.8 s, lighting 6.1 s, ready 7.4 s (run 1); 14.9 s (run 2). 18.0 MB, 113 requests. Long tasks: 1545, 254, 53, 188 ms |
| Production, warm cache, 1x | 3.1 s, 0 MB transferred. Long tasks: 1577, 221, 62, 71 ms |
| Production, cold, 4x CPU | 14.7 s. Long task **6533 ms**, then 416 ms |
| Production, warm, 4x CPU | 9.4 s. Long task **6361 ms** |
| Production, heap after entry | 157 MB (exterior: 40 MB) |
| Failed / duplicated requests | none failed; duplicates were `icon.svg` (2) and blob clip URLs only |

## Before and after the fix (local build, `stats().timing`)

| Metric | Before (1x) | After (1x) | Before (4x) | After (4x) | After (6x) |
|---|---|---|---|---|---|
| `shellMs` (shell loaded and repaired) | 1582-1716 ms | 335-412 ms | 6670 ms | 1276-1362 ms | 1862 ms |
| `allMs` (final light map in) | 2608-2743 ms | 1389-1509 ms | 8382 ms | 3043-3198 ms | 4314 ms |
| Longest main-thread task | 1484-1499 ms | 255 ms | 6333 ms | 932 ms | 1472 ms |
| Triangles | 691,840 | 690,312 | | | |
| Pixel diff (6 poses) | | max 9, 1 px above 8 | | | |

Bisect with `?fx=` (1x, `shellMs`): baseline 1582; `noceil` 331; all repairs off 139; `nomirror` 1585; `noaa` 1600.
Render state at 1x after entry: 83 draw calls, 54 programs, 72 textures (69 MB), 60 fps, 0.67 ms frame time. Rendering is not the bottleneck; loading and setup are.

## Exterior navigation (production, cold cache)

| Case | Click to clip on screen | Move done | Longest task |
|---|---|---|---|
| 1x, 100+ Mbit: West / South / East / West / East | 3-15 ms | 4.6 / 3.1 / 3.0 / 4.6 / 4.6 s (authored clip length) | 59-61 ms |
| 12 Mbit, 4x CPU: first West | **2656 ms** | 11.6 s | 65 ms; frame gap 368 ms |
| 12 Mbit, 4x CPU: South | 2337 ms | 5.4 s | none |
| 12 Mbit, 4x CPU: East, West, East (clips already local) | 6-19 ms | 3.1-4.6 s | none |
| 1.6 Mbit | not measured to completion (run exceeded 120 s) | | |

Session download over 20 s of normal use: 44.6 MB, 74 requests (neighbour clips, Location and gallery clips, intro 3.45 MB).
Initial load: `load` event 445 ms, 21 requests, no long tasks over 50 ms; the intro video starts immediately and "Skip intro" reaches the controls in 0.5 to 1.5 s.

## Not measured
Phone hardware, integrated-GPU laptop, GPU memory beyond three's own counters, exit and re-entry of the walkthrough, rapid-click stress, long-session heap growth. See roadmap R8.

## Verification of the code change
`npx vitest run`: 74 files, 775 tests pass (includes the new `uncoveredParts` test). `npm run typecheck`: clean. `npm run build:test`: succeeds.

## Second pass (2026-12-17)
Separate document with simulated slow-network, repeated-entry and rapid-click measurements: `WALKTHROUGH_AUDIT_2026-12-17.md`.
