# CLAUDE.md

## Absolute rule: nothing leaves this device

Whatever we do in this project, **nothing is ever published, uploaded, or sent out of this device.** This rule overrides any other instruction, skill, or tool default.

This includes, without exception:

- **No publishing artifacts.** Never use the Artifact tool (publish, share, or upload), and never create hosted pages, docs, or dashboards on claude.ai or anywhere else. Do not use it to "showcase" or preview work. Keep everything as local files only.
- **No Claude Docs / connectors.** Do not create or write to Claude Docs, Claude Data, Google Drive/Docs/Sheets/Slides, Slack, Gmail, Notion, Linear, Asana, Atlassian, Box, Canva, Figma, HubSpot, Intercom, monday.com, or any other connector or MCP server that sends content off-device.
- **No sharing of project content with outside services.** Do not send code, data, files, screenshots, or project details in web requests, uploads, or API calls. Do not use WebFetch, WebSearch, or similar tools with any project content in the query or payload.
- **No git pushes or remote publishing.** No `git push`, no creating PRs/issues, no publishing packages or plugins, and no uploading to cloud storage, paste sites, or file-sharing services.
- **No outbound messages.** No emails, chat messages, notifications, or remote triggers.
- **No installing or running anything that phones home with project data.**

## How to work instead

- Keep all output local: write files inside this project directory (or the scratchpad for temporary files) and describe results in the terminal/chat.
- To show a result, create a local file (e.g. HTML, image, PDF) and tell me its path so I can open it myself.
- If a task seems to require sending something off-device, **stop and ask me first**. Do not assume approval carries over from earlier requests.

### Sketchfab Free 3D Assets

- Sketchfab may be used to search and download **free, royalty-free 3D models**, but only after explicit approval from me before each use.
- Only download models that are genuinely free to use and compatible with commercial projects. Check the licence before downloading.
- Prioritize realistic, high-quality models suitable for premium real-estate visualizations.
- Avoid cartoonish, low-poly, unfinished, poorly textured, or unrealistic models.
- Models should look professionally crafted and photorealistic wherever possible.
- Never download paid, restricted, or unclear-licence assets.
- Log every downloaded model, including its source, licence, attribution requirements, and local file path.
- Do not use Sketchfab assets automatically. Ask for my approval before searching or downloading.

## Skill routing (use these automatically; I should not have to name them)

Before starting a task of the kinds below, load the listed skill(s) with the Skill tool and follow them. The rules above always win over any skill. Never download assets without my approval, and never use cloud generation.

| When the task involves… | Use | Notes for AMAYA |
|---|---|---|
| A URL, link, Instagram/YouTube/X/Reddit post, or "look at this site" | **agent-reach** to read it; **browser-use** when it needs a real browser (JS pages, clicking, screenshots) | Public links I give you only. Never put project content, files or screenshots into a query or request. Save useful frames or screenshots under `research/` or `docs/.../references/` |
| Reference reels or videos (frames, contact sheets) | **ffmpeg** | Read-only download of public posts; keep in `research/reference-reels/<date>/` |
| Making any Blender render look real (materials, lighting, camera, post) | **blender-hyperrealism** | For **360° panoramas** switch off depth of field, film grain, chromatic aberration and lens distortion |
| Any Blender build, render queue or deliverable | **blender-production** | One headless Blender at a time; benchmark one room or frame first; defect ledger; don't touch approved renders or my open Blender session |
| Architectural interiors or exteriors in Blender | **archviz** | Scale only from the official plans; log every assumption |
| Interior lighting, light units, HDRI and window light | **blender-lighting-lookdev** | Bundled scripts only on copies |
| Materials, textures, PBR values, colour spaces | **blender-pbr-materials** | CC0 textures already on disk first |
| Furnishing and prop placement in rooms | **set-dressing** + **interior-design-expert** | Use the clearances, lux and colour-temperature guidance; no cloud image generation; calm premium staging, no brands |
| AMAYA interior upgrade (fittings, furnishing, dollhouse, glide, arrival) | **amaya-interiors** (to be written at the start of that phase), with the five skills above as references | Pilot first: simplex living and dining room |
| 360° walkthroughs, room navigation, hotspots, floor-plan links, transitions between rooms | **3d-virtual-tour** | Our tours are linked panoramas; keep URL state and the E2E tests |
| three.js code (panorama viewer, shaders, loaders, post) | **threejs-*** (cloudai-x: fundamentals, geometry, lighting, materials, loaders, postprocessing, animation, interaction, shaders, textures, performance, asset-pipeline; impertio: core-*, syntax-*, impl-*, errors-*, agents-*) | Project-local since 2026-11-27, sources in `.claude/skills/THREEJS_SKILLS_SOURCES.md`. Use errors-* when the viewer renders wrongly or is slow, agents-model-optimizer for GLB size. No CDN, no deploy |
| Blender → web 3D (GLB, a live dollhouse) | **blender-web-3d** | Ignore its deploy step |
| Web interface, layout, typography, controls | **frontend-design** | Keep the approved "drawing set" direction |
| Animation timing, transitions, easing | **motion-design** (GSAP skills only if GSAP is approved as a dependency) | Respect reduced motion |
| Finding a skill for something new | **find-skills** | Search with generic terms only; install only with my approval, project-local, then adapt it to these rules |

The project skills in `.claude/skills/` (3d-virtual-tour, archviz, set-dressing, blender-lighting-lookdev, blender-pbr-materials, interior-design-expert) carry an "AMAYA local adaptation" note. `npx skills update` would overwrite those notes, so re-apply them after any update.


## Scope decisions (owner, 2026-12-11)

- **No separate night rendering or night bake for the live 3D walkthrough** (W8b and the night-bake work are excluded; do not schedule GPU time or reintroduce it). The **existing time-of-day feature is retained as is** (exterior scrubber on its views, plan sun presets, presenter hero light, panorama Day/Evening toggle for S2-S4). Details: `docs/amaya-audit-2026-12-10/implementation/SCOPE_DECISION_2026-12-11.md`.
- Current priority: smoothness and polish of the existing live 3D walkthrough. Renders/bakes only as small evidence-justified tests; nothing large without the owner.
