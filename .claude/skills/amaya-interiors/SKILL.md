---
name: amaya-interiors
description: Plan, model, dress, light and render the two AMAYA representative interiors (simplex, duplex) and their walkthrough
  nodes to premium archviz quality. Use for any AMAYA interior, room, panorama, dollhouse or interior-transition work.
---

# AMAYA interiors

Read first: CLAUDE.md (nothing leaves the device; approvals), docs/amaya-interior-rethink/06 (direction), 07 (room plan),
01 (what went wrong before). Load with it: blender-production, blender-hyperrealism, archviz, set-dressing,
interior-design-expert, blender-lighting-lookdev, blender-pbr-materials (all AMAYA-adapted).

## Non-negotiables
1. Scenes are hand-planned .blend files per home, NOT generated from a raster of the plan. Scripts automate export,
   rendering and checks only (lesson of N5, docs/amaya-interior-rethink/01).
2. The official sheet is the source: printed sizes, door swings, drawn wardrobes, kitchen fittings, beds, sofa/dining layout.
   Everything else goes into the scene's ASSUME log and is labelled "illustrative" in the product.
3. No downloads without the user's approval per asset; log source, licence, attribution, path in ASSET_LOG.md.
   Never cloud generation (Blender MCP generate_3d / generate_gaussian_world, image generators).
4. One headless Blender at a time (`/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup`); run `pgrep -fl Blender.app` first and never touch the user's open Blender, the `mcp__blender__*` tools, or approved renders; check ListAgents for peer sessions.
5. Approved 2026-11-27 (user): decisions D-I1..D-I9, D-C, D-U as recommended in docs/amaya-interior-rethink; download of the PROPOSED free list only (CC0 / CC BY, commercial-compatible, not NoAI); log every asset in docs/amaya-interior-v2/assets/ASSET_LEDGER.md. Nothing is published, uploaded, deployed or sent off-device; no Artifact / Claude Docs tools.
6. Single source of truth for geometry: docs/amaya-interior-v2/shell/<home>.json (every value tagged S = on the official sheet, A = assumption). Scene scripts, dollhouse, proxy GLB, node JSON and viewer hotspots all read it.

## Look (the 'Stone, Oak & Linen' direction)
- Palette and values: docs/amaya-interior-rethink/06 §3; kit materials in visual-test/phase6/interior_concept/kit.py.
- Every edge bevelled (2–5 mm joinery, 10–60 mm upholstery + subdivision); no flat roughness; skirting, frames,
  shadow gaps, curtain pockets, coves.
- Story clusters 3–7 props per surface; no brands or readable text; calm, lived-in, never cluttered.
- Light: physical sky + sun (east homes ~09:30), N4 window panorama for camera/glossy rays only, portals on big glazing,
  practicals always on softly (cove 2700 K, downlights 3000 K, lamps 2400 K). AgX Medium High Contrast; expose on an 18 % card.

## Room templates (Indian premium apartment)
- Living: seating group per sheet, rug 300 mm inside the seating, media wall where the sheet draws a unit, focal point = view.
- Dining: 750–760 mm table height, 900 mm clearance behind chairs, pendant 750 mm above the top.
- Kitchen: hob + chimney hood, sink under or near a window, tall units (fridge, ovens, pantry), 900 mm worktop,
  600–650 mm depth, 1000 mm+ aisle, under-cabinet light, wash/store behind doors.
- Bedroom: bed per sheet, 600 mm side clearance, wardrobe per sheet (600 mm deep), reading chair if drawn.
- Bath: WC, basin/vanity, shower as drawn; mirror light; never a node facing the WC.
- Puja (duplex landing): travertine + brass niche, warm light; respectful, no figures or text.

## Nodes and cameras
- Panoramas 1.50 m, level, one shared world heading, 8192x4096 master, 512 spp adaptive 0.01, OIDN; no DOF/grain/CA/distortion.
- Node lists: docs/amaya-interior-rethink/07. Consecutive nodes see each other; 2–3 nodes in big rooms.
- Per node export: pano (EXR→posted WebP/AVIF tiles 512 + 2048/4096 previews), depth (true distance), node JSON
  (position, heading, links with floor positions of markers), proxy GLB per home.

## Process (per home)
1. Trace shell from the sheet → greybox → user check of proportions (plan render).
2. Room plans drawn over the sheet → furniture + joinery → kit materials.
3. Light rig → ONE benchmark node at 8K → user review → freeze look.
4. Batch nodes (resumable) → contact sheet + defect ledger → post → viewer data → E2E + probe.

## Defect ledger categories
scale, missing fitting, empty surface, blank-wall node, CG edge, flat material, light leak/blotch, fireflies,
exposure (crushed or clipped), window mismatch, heading mismatch, stitching seam, label/text, brand.

## Lessons and standards fixed in I-1 (2026-11-27; the scripts are visual-test/phase7/interiors_v2/)
- **Pipeline:** `home_<home>.py` (scene) + `rooms2.py` (rest of the home) + `kit2.py` (helpers). Resumable per node (`.json` sidecar with a config hash; `--force` to redo). Look development at 2048 wide / 128 spp (about 30 s a node); finals at 8192 wide, 128-192 spp (8 to 12 min a node on the M4 Pro GPU). Devices: GPU only (`AMAYA_DEVICES=gpu`, default), 14% faster than hybrid and leaves the CPU free for web work.
- **Masters** are 8-bit RGB PNGs that Blender dithers itself (`render.dither_intensity=1`), then `tools/make_tiles.py` cuts p2k/p4k/512-px tiles (WebP). PIL cannot read 16-bit RGB PNG and the Homebrew ffmpeg is broken; do not go back to 16-bit masters without a reader.
- **Heading contract:** equirect u=0.5 is +x (east) for every node, u increases to the right towards the south. World-env mapping: with the world shader's Generated coords, env u=0.5 lands on +x at rotation 0 (tools/env_heading_test.py proves it); south 90, west 180, north 270. The N4 window panoramas' image centre faces their own side (panos.py SIDES). A render that silently misses its env file looks like blank haze: check for it first.
- **Node standard:** eye 1.5 m; >= 0.65 m from furniture taller than 0.7 m, 0.35 m from low furniture, 0.9 m from sheers; never under a fixture; stand in walking space; nodes 2-3 m apart. Door leaves linking nodes are modelled open (92 degrees, swing and hinge from the sheet).
- **Sheet reading:** `tools/sheet_grid.py x0 y0 x1 y1 out.jpg` crops the official sheet by local metres with a labelled grid; read doors, beds, wardrobes from it. Earlier eyeballed rects were up to 0.3 m off.
- **Assets:** imported glTF is recoloured with `recolor()` (luminance ramp keeps weave detail) or `retarget_material()`; `import_gltf(..., head=(hx,hy))` turns a bed so its headboard faces a direction; veneers via `mat_arm` with vertical grain on x-facing (VX) or y-facing (VY) faces. Poly Haven sofa_02/03, dining_chair_02, throw_pillows_01 are NOT used (period/loud).
- **Looks that failed and were fixed:** regular sheers read as vertical blinds (use `curtain2` + `mat_sheer2`, fewer wider folds); box cushions on a modelled sofa look like blocks (use the model's own pillows); cool sky makes oat upholstery blue-grey (air density 0.55, aerosol 1.6, warmer fabric ramps); glass reflections at 100% ghost lamps and pendants (scale to 55%).
