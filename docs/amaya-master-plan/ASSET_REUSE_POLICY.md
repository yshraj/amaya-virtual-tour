# Asset reuse policy (people, vehicles, trees, plants, street furniture)

**Date:** 2026-11-23, from your instruction. It applies to every remaining phase, both the Blender renders and the web.
**Principle:** reuse the approved models intelligently. We don't need dozens of unique models to make a believable environment. New downloads are the exception, never the default.

## 1. What we already have (reuse these first)

| Library | Contents | Where it may be used |
|---|---|---|
| `visual-test/phase3/assets/sketchfab/optimised/sketchfab_lib.blend` | 24 normalised variants from 17 approved models: detailed hatchback, sedan and SUV; car pack; walking and standing people; family group; guard | Blender stills. Web only if `web_ok` is set (manifest) |
| `visual-test/phase3/out/web/streetlife_kit.glb` | 12 web-ready variants: 6 pack cars, 6 people at about 6k triangles each, 512 px textures, meshopt. 1.0 MB on disk | Web runtime instances |
| Procedural generators (`lib/p3_vehicles.py`, `lib/p3_people.py`) | 10 pedestrian variants, the vehicle classes, deterministic seeds | Background LOD in renders; distant traffic stays procedural (accepted) |
| Phase 2 vegetation kit and Phase 3 planting | Tree and shrub species used for 123 site trees, 157 shrubs, 318 avenue trees and 793 park trees | Renders. The web gets an instanced low-poly subset (Phase 4, M7) |
| Poly Haven CC0 materials and HDRIs (lookdev library) | Ground, paving, sky | Both |

## 2. Reuse rules

| Rule | How it is applied |
|---|---|
| **One model, many placements** | Blender: collection instances (already how `p3_assets.py` swaps models). Web: one `InstancedMesh` (or a BatchedMesh) per variant, never a copy per placement |
| **Vary each placement** | Rotation jitter, lane offset and spacing come from a seeded random draw. Colour: per-instance tint (`instanceColor` on the web, an object-colour attribute in Blender; the detailed Sketchfab cars need a body-paint mask first, see O-8). Mirror-flip people where the model allows it. Uniform scale ±3% for people and plants |
| **Avoid visible repetition in the foreground** | Within 35 m of a hero camera (or of the web's street-level viewpoints): no identical variant and colour within 15 m of each other, and no two identical people next to each other. Farther away, repetition is acceptable |
| **Simplify with distance (LOD)** | Renders: detailed models within 35 m, mixed at 35–70 m, pack cars at 70–320 m, procedural beyond. These are the accepted p3final3 radii. Web: the street-life kit only at the "high" quality tier and near the camera; simple boxes or nothing at "low"; never in the floor-cutaway or unit views |
| **People where it matters** | Realistic people only near street-level hero cameras, site residents and gate guards. No people in aerial-only areas beyond what reads as life |
| **Determinism** | Placement uses fixed seeds, so a rebuild reproduces the same frame. A variation change uses its own seed, so other placements don't move (the p3final3 practice) |
| **Licence flags travel with the instance** | `skf_uid`, `skf_noai`, `skf_web_ok`, `skf_variant` on every swapped object. The web exporter drops `web_ok = False`. Use `--ai-safe` for any frame that goes to an AI tool |

## 3. When a new model may be added

All three conditions must hold:
1. A **final** camera view (render or web) shows a gap that is visible at its intended distance. A 100% crop alone is not enough.
2. No existing variant, recoloured or re-posed, closes that gap.
3. You approve the specific search or download (CLAUDE.md). The licence is checked and the model is logged in `SKETCHFAB_MANIFEST.json` and `ATTRIBUTION_AND_CREDITS.md`.

Otherwise the idea goes to `docs/phase3/OPTIONAL_IMPROVEMENTS.md`.

## 4. Budgets (so reuse stays cheap)

| Target | Budget |
|---|---|
| Web street-life kit | ≤ 1.5 MB on disk, ≤ 16 MB on the GPU, ≤ 12 draw calls for all street life (one per variant) |
| Web trees and plants | ≤ 4 variants, instanced, ≤ 0.5 MB |
| Render memory | Stay under the 16 GB planning budget (p3final3 peak 13.84 GB, auxiliary) |
