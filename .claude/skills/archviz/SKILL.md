---
name: archviz
description: Architectural visualization in Blender for interiors/exteriors with real-world scale, camera composition, PBR materials, and still/animation delivery via MCP.
license: MIT
metadata:
  author: https://github.com/arjun988
  version: "1.0.0"
  domain: blender
  role: specialist
  triggers: archviz, architectural visualization, interior render, exterior render, real estate render, architecture viz
  related-skills: environment-artist, materials, lighting, camera-cinematography, rendering, compositing, lookdev
---

> **AMAYA local adaptation.**
> - Installed 2026-11-25 with the user's approval, project-local, for the AMAYA interior upgrade (docs/amaya-next-phase/17_SKILLS_RESEARCH.md). CLAUDE.md overrides this skill: nothing is published, uploaded or sent off the device.
> - **No downloads without the user's explicit approval for each asset** (HDRIs, textures, models; Blender MCP `search_assets`/`import_asset` included). Never use cloud generation (`generate_3d`, `generate_gaussian_world`, image generators). Log every approved asset with source, licence and path.
> - For **360° equirect panoramas**: no depth of field, no grain, no chromatic aberration or lens distortion; camera at eye height (≈1.5 m); verticals are inherent. Stills (dollhouse, hero) may follow the normal camera advice.
> - Real-world scale comes from the official sales plans (printed sizes); never invent dimensions; log every assumption. Don't modify approved renders or the user's open Blender session. One headless Blender at a time.

# Archviz

Real-world scale architecture. Clean cameras. Believable materials. Delivery stills.

## When to Use

- Interior/exterior architectural presentations
- Real-estate style stills and simple walkthroughs
- Material/lighting lookdev for spaces

## Workflow

```
CAD/scale check → Greybox → Final modeling → Materials
  → Cameras → Lighting (HDRI + practicals) → Render → Comp
```

## Scale & Modeling

- Millimeter–meter accuracy where specs exist
- Straight verticals; controlled bevels on visible edges
- Separate glass, frames, furniture collections

## Cameras

- Verticals corrected (shift) for exteriors when needed
- 24–35mm interiors common; avoid extreme wide unless intentional
- Use `camera-cinematography`

## Lighting

- HDRI for exteriors / window light
- Practical lamps as mesh lights
- Soft GI; avoid game-style single harsh key unless styled

## Delivery

- High-res stills; optional depth/mist for comp
- `compositing` for exposure polish
- Keep layered EXR for revisions

## Constraints

### MUST DO
- Verify real-world scale early
- Lock cameras before heavy grade
- Keep glass/IOR plausible

### MUST NOT DO
- Game lowpoly shortcuts on hero archviz plates
- Over-saturate materials

## Reference Guide

| Topic | Reference | Load When |
|-------|-----------|----------|
| Archviz Camera | `references/archviz-camera.md` | When needed |
| Archviz Lighting | `references/archviz-lighting.md` | When needed |
