---
name: set-dressing
description: Set dressing and environmental storytelling placement for interiors and exteriors using prop density, narrative clusters, and readability rules via MCP.
license: MIT
metadata:
  author: https://github.com/arjun988
  version: "1.0.0"
  domain: blender
  role: specialist
  triggers: set dressing, dressing, storytelling props, interior dressing, clutter, narrative placement, set decals
  related-skills: prop-artist, scene-assembly, environment-artist, horror-style, qa-review
---

> **AMAYA local adaptation.**
> - Installed 2026-11-25 with the user's approval, project-local, for the AMAYA interior upgrade (docs/amaya-next-phase/17_SKILLS_RESEARCH.md). CLAUDE.md overrides this skill: nothing is published, uploaded or sent off the device.
> - **No downloads without the user's explicit approval for each asset** (HDRIs, textures, models; Blender MCP `search_assets`/`import_asset` included). Never use cloud generation (`generate_3d`, `generate_gaussian_world`, image generators). Log every approved asset with source, licence and path.
> - This is a premium sales visual of an unbuilt home: story clusters must be calm and aspirational (no mess, wear or "abandoned" beats; the horror/sparse sections do not apply). No branded products, logos or readable trademarks.
> - Props come only from assets already on disk, approved downloads, or procedural modelling. Keep camera positions and the walking routes between rooms clear.

# Set Dressing

Story through placement. Controlled clutter. Readable clusters.

## When to Use

- Interior/exterior dressing passes
- Narrative prop clusters
- Avoiding empty or overstuffed spaces
- After modular layout is locked

## Workflow

```
Layout locked → Hero narrative props → Secondary clusters
  → Background filler → Decals/wear → Lighting check → QA
```

## Density Rules

| Zone | Density |
|------|---------|
| Hero interact zone | High intent, low noise |
| Midground | Supporting story clusters |
| Background | Sparse; silhouette only |
| Traversal path | Clearance for player/camera |

## Cluster Method

1. Pick a story beat (meal abandoned, workbench used, escape rushed)
2. Place 3–7 props that sell the beat
3. Add 1–2 wear/decal cues
4. Stop — do not fill every surface

## Prop Sources

- `prop-artist` for unique pieces
- Kitbash / modular libraries for filler
- Instance repeats; vary rotation/scale slightly

## Horror / Sparse Styles

- Fewer props, more meaning
- Negative space intentional
- Coordinate with `horror-style` / `psx-horror-style`

## Constraints

### MUST DO
- Dress after greybox navigation works
- Keep player/camera paths clear
- Instance repeated meshes

### MUST NOT DO
- Uniform clutter wallpaper
- Block doors/windows without story reason

## Reference Guide

| Topic | Reference | Load When |
|-------|-----------|----------|
| Story Clusters | `references/story-clusters.md` | When needed |
| Density Map | `references/density-map.md` | When needed |
