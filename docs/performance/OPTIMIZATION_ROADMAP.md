# Optimization roadmap

| # | Fix | Status | Expected impact | Risk |
|---|-----|--------|-----------------|------|
| R0 | Skip far faces in `uncoveredParts` (F1) | **Done, committed** | Longest walkthrough-entry task 1.5 s to 0.23 s (1x), 6.3 s to 0.93 s (4x) | Low. Pixel-compared in 6 poses; 775 unit tests pass |
| R1 | Bake the load-time repairs (ceiling clip, dedupe, trim, sill, niche, ensuite door) into `simplex_v2_shell` offline, behind a flag | Todo | Removes the remaining ~330 ms (1x) / 1.3 s (4x) of shell processing | Medium: needs a Blender/gltf-transform export step and a visual diff. Do not touch approved renders |
| R2 | Real cache headers in production: deploy the release build (hashed `/live3d/v-<hash>/`) and add `vercel.json` headers for `/media`, `/renders`, `/data` | Todo, **needs owner approval (production setting)** | Removes revalidation of ~100 URLs per visit; makes warm walkthrough entry network-free | Low. Stale data risk for unhashed JSON: use `stale-while-revalidate` |
| R3 | Yield inside shell processing: process meshes in slices with `await nextFrame()` (the viewer already does this for probes), so no task exceeds ~50 ms | Todo | Keeps loader and cursor alive on slow CPUs even before R1 | Low to medium: processing order matters (`trim` must come after the fixes) |
| R4 | Move `lm2_etc1s.ktx2`, `env_multi.jpg` and the transcoder into `prefetchLiveWalk` and start it on plan hover; also warm on idle after the tower is chosen | Todo | Walkthrough cold entry bytes after click drop from 18 MB toward the 4.5 MB light map | Low |
| R5 | Rank the clip warm queue: adjacent clips, then the second hop, then Location/gallery; one fetch at a time on 3g/low memory | Todo | East to West first click on a 12 Mbit link: from 2.7 s wait to near zero | Low. Visible behaviour unchanged except fewer wasted bytes (44.6 MB in 20 s today) |
| R6 | Shader pre-compilation: `renderer.compileAsync` for the shell materials before the first frame, with `KHR_parallel_shader_compile` | Todo | Moves ~265 ms (1x) of link time off the first frame | Low. Needs measurement first |
| R7 | Adaptive quality: dpr cap 1.5 today; drop GTAO and shadow resolution by measured frame time (the `createPerfDetector` already offers the photo walkthrough) | Todo | Smooth walking on laptops with weak GPUs | Medium: visual change, needs owner sign-off |
| R8 | Measure on real phones and an integrated-GPU laptop; test exit/re-enter and 50 repeated navigations for heap and GPU growth | Todo | Closes F6 | None |

Order: R0 (done), R2, R4, R5, R3, R1, R6, R7, R8. Deploy nothing until the owner approves.

## Update 2026-12-17 (second pass, local, uncommitted)
- R5 **partly done**: ranked warm chain (neighbours, pull-up, second hop, gallery), 3G and low-memory tier, cancellable reverse-clip fetch, bounded clip cache. Measured at 12 Mbit and 4x CPU: East to West wait 1.3 s to 0. No gain at 1.6 Mbit (bandwidth bound). See `WALKTHROUGH_AUDIT_2026-12-17.md`.
- R8 **partly done** (simulated only): six enter/exit cycles, 120 rapid clicks, tab freeze/resume, refresh during load, context loss. No real phone or integrated-GPU laptop yet.
- New fixes: furniture failure no longer enters an empty home, GL context loss rebuilds the walk, WebGL2 probe cached.
- Still open: R1, R2 (owner approval), R3, R4, R6, R7.
