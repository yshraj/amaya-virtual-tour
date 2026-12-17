# AMAYA V1 product architecture

> **2026-11-24:** superseded for implementation by [`docs/AMAYA_V1_IMPLEMENTATION_ROADMAP.md`](../AMAYA_V1_IMPLEMENTATION_ROADMAP.md). Kept as history; the journey tiers are replaced by `amaya-revised-direction/BUYER_JOURNEY.md`; D-3 was settled at M0 (Next.js).


**Date:** 2026-11-21. This builds on `docs/amaya-reference-audit/AMAYA_V1_PRODUCT_SPEC.md` and `TECHNICAL_ARCHITECTURE.md`, updated for:
- builder independence;
- the Phase 0/1a findings;
- the free-tool research;
- the explicit premium-photoreal goal.

## 1. Product goal and principles

Let a buyer understand AMAYA as a real place and choose a specific home, then enquire about *that* home, on a laptop or a phone.

1. **Photoreal at rest, light in motion.** Every resting view is a Cycles render (still, panorama or film). The live 3D handles navigation, selection and cutaways.
2. **One geometry, one selection.** A single parametric model feeds the renders, the masks and the web GLBs. The selected tower, floor or home is the same in renders, 3D, 2D plans, lists, the URL and the enquiry form.
3. **Real plans, honest labels.** Every number comes from the brochure, the plans or our measured reconstruction, with its confidence shown where it matters ("artist's impression", "indicative").
4. **No invented sales data.** Availability, prices and payment plans appear only when verified data exists. Until then, the UI for them is hidden, not mocked.
5. **No builder dependency for the build.** Everything in "Essential V1" can be built from the material we already have plus public data. **Public launch is a separate legal condition:** promoter authorisation or the operator's RERA agent registration, plus legal sign-off (D-10).

## 2. The buyer journey (17 steps), tiered

**Tiers:**
- **E** = Essential V1.
- **V** = Valuable V1 addition (in V1 if time allows).
- **F** = Future.
- **X** = do not attempt without additional verified data. The mechanism may be built but stays hidden.

| # | Step | Tier | What the buyer gets | How it's built |
|---|---|---|---|---|
| 1 | Premium landing | **E** | Full-bleed photoreal aerial (landscape and portrait variants), tower cards, project stats | Cycles hero + registered mask (mode D). Stats from official text only (the unit count is shown only once reconciled) |
| 2 | Cinematic introduction | **V** | 15–30 s intro film: arrival → towers → podium → skyline | Pre-rendered Cycles film from authored cameras (overnight renders). Skippable; reduced-motion aware |
| 3 | Real-world location and surroundings | **E** (2D map + POIs; real surroundings in renders) / **V** (live 3D context in the web scene) | Map with site pin, curated POIs and distances/travel times; renders show the real road network and neighbourhood | MapLibre + self-hosted PMTiles; OSM + footprint/height data → Blender context (Phase 3) |
| 4 | Interactive site plan | **E** | 3D masterplan ⇄ 2D SVG site plan, with gardens, amenities and entrances | Traced calibrated site plan (9312 px, 5.30 pt/ft) → SVG + 3D |
| 5 | Three-tower selection | **E** | Hover and click towers on the render, in 3D and in lists | Mask + BatchedMesh proxies |
| 6 | Exterior visualisation | **E** | 3–5 registered tower views + dusk hero; zoom into façade details | Cycles stills, each with a camera JSON → clickable per home |
| 6b | Amenities | **E** | The double-height indoor podium amenities (café, gym, pool, banquet, play) | Our own amenity renders (the official CGI belongs to the builder, and the pool image is stock), or text + plan only (D-14) |
| 7 | Floor selection | **E** | Floor rail/list; hover floors on the render; duplex-aware stepping | Store + proxies |
| 8 | Floor cutaway | **E** | Floors above hidden; floor plate with 4 homes (2 Sky Villas on floor 30) | Per-floor node visibility + section caps |
| 9 | Apartment selection | **E** | Pick on render, plate, list or URL; unit card | 330 unit proxies (count provisional) in BatchedMesh |
| 10 | Real floor plans with dimensions | **E** | Redrawn plan sheets per type (3BHK, duplex L/U, Sky Villa) with room dimensions and a key plan | Vector SVG traced from the 200 dpi plans |
| 11 | Configurations and specifications | **E** | Type, carpet area (if verified from the public RERA record, D-10), SBA, rooms, balconies, specification list | `amaya.json` + `project-spec.json` (official values). RERA practice is carpet-based, so showing only SBA is a launch-compliance risk (D-10) |
| 12 | Interior visualisation | **E** (3BHK) / **V** (duplex, Sky Villa, labelled artist's impression) | Photoreal interior stills | Cycles interiors from real plans; materials matched to the 13 sample-flat photos |
| 13 | 360° room and balcony views | **E** (3BHK rooms) / **V** (balcony, other types) | ~6 hotspot panoramas per type | Cycles equirect renders → Photo Sphere Viewer (tiled) |
| 14 | Window view and surroundings | **X as "accurate"** / **V as "indicative"** (decision D-7) | View out by floor band and facing | Accurate needs real photography. Indicative = render from our reconstructed context, clearly labelled |
| 15 | Availability and pricing | **X** | Status colours, counts, prices | Mechanism built and tested (status texture), switched on only by a verified `inventory.json` |
| 16 | Payment plan | **X** | Plan and per-unit split | Mechanism only, until verified data exists |
| 17 | Enquiry and viewing booking | **E** (form + home prefill) / **F** (calendar booking) | Enquiry about the selected home | Form + validation + consent. The home is described as **tower / floor / position-facing / type**, never as a provisional unit number a sales team can't map. **Delivery endpoint is decision D-8** |

**Future (F):**
- free first-person walkthrough (RED for V1 per the feasibility report);
- further flight films;
- time-of-day switcher;
- compare and shortlist;
- additional languages;
- live CRM sync;
- Gaussian-splat free-roam interiors;
- amenity 3D tour;
- AR.

**Mandatory honesty labels:**
- "artist's impression" on renders and interiors not derived from photos;
- "indicative" on surroundings and views;
- "dimensions as per brochure plans";
- map attribution (OSM/ODbL, building datasets).
- Launch-compliance items (e.g. the RERA registration number) are in §6.

## 3. Information architecture
```
AMAYA (deep-linkable single-page app with SEO pages)
├── Landing: registered hero (+ intro film option) + tower cards
├── Explore
│   ├── Site    : 3D masterplan ⇄ 2D site plan
│   ├── Tower   : A / B / C → floor rail + list + podium amenities
│   ├── Floor   : 3D cutaway ⇄ 2D plate → homes
│   └── Home    : card → plan sheet · interiors · 360 · [view] · Enquire
├── Location   : map, POIs, distances
├── Amenities  : podium amenities per tower
├── [Payment plan] (hidden until verified data)
└── Enquire    : form prefilled with the selected home
URL state: /?t=B&f=17&u=B-1701&v=plan|tour|view   (unit IDs provisional: {Tower}-{floor}{pos})
```

## 4. Data architecture

| File | Owner | Contents | Notes |
|---|---|---|---|
| `spec/SPEC_REGISTER.md` + `spec/spec.json` (new, Phase 1) | Us | Every dimension and fact with value, unit, **confidence** (OFFICIAL / OFFICIAL-PLAN / MEASURED / DERIVED / ESTIMATED / INTERPRETED), source and the views that confirm it | Replaces scattered copies (spike 3.7 m, POC 3.83 m, etc.) |
| `amaya.json` | Generated | Towers, floors (use, units), units (type, position, mirror, floors), polygons (plate, units, core) | Generated from tracing + spec; schema as in `TECHNICAL_ARCHITECTURE.md` §5.1, with updated values |
| `renders/{id}.camera.json` | Generated by Blender | Focal length, sensor fit, shift_x/y, clip, matrix, resolution, crop | Drives the registered masks (spike format) |
| `inventory.json` (optional) | A future verified data owner | Status/price per unit, timestamp, source | Absent means the status UI is hidden |
| `assets/ASSETS_MANIFEST.json` + attribution ledger | Us | Every downloaded asset: URL, licence, hash, where used (stills / web) | Extends the existing manifest. Separate "web-shippable" flag (Megascans etc.) |
| `context/` (Phase 3) | Us | Merged footprints + heights + roads (GeoJSON), plus the ODbL derivative-database archive | Credits per research note C §7 |

**Validation (CI script, fails the build):** unit IDs in `amaya.json` ⇔ proxy names in the GLBs ⇔ SVG ids ⇔ render masks.

## 5. Technical architecture

```
┌─────────────────────────── Authoring (local, offline) ────────────────────────────┐
│ Plans/renders ─► trace (SVG/JSON) ─► spec.json + amaya.json                         │
│                                       │                                             │
│ Blender 5.2 LTS (headless Python, --offline-mode; Blender MCP = inspection only)     │
│  ├─ geometry: build_towers (parametric, tagged) · build_site · build_context (GIS)   │
│  ├─ lookdev: amaya_lookdev_library.blend (materials, world/sun, cameras, settings)   │
│  ├─ Cycles: stills (+ camera.json) · panoramas · intro/transition films              │
│  ├─ QA: camsolve / make_compare / measure_registration vs official renders            │
│  └─ export: proxies, occluders, clean exterior, baked interiors/context ─► glTF      │
│        └─► gltf-transform 4.5 (dedup, instance, weld, simplify, meshopt, KTX2/4.4)    │
└────────────────────────────────────────────────────────────────────────────────────┘
┌──────────────────────────── Runtime (browser, static) ─────────────────────────────┐
│ Next.js 16 static export · React 19 · TypeScript                                    │
│  ├─ Store (Zustand) + URL sync: {tower, floor, unit, view, mode, tier}              │
│  ├─ RegisteredRender: <img>/<video> + mask (ID render target from camera.json)      │
│  ├─ Scene3D (R3F 9 + drei 10, three pinned, WebGL2; WebGPU tier later):             │
│  │    site · towers (LOD) · BatchedMesh unit proxies · cutaway · CameraControls     │
│  ├─ Plans2D (SVG, same ids) · InteriorViewer (Photo Sphere Viewer, tiled)           │
│  ├─ MapView (MapLibre + self-hosted PMTiles) — one WebGL context at a time          │
│  └─ Enquiry form → endpoint (decision D-8)                                          │
│ Testing: Vitest · Playwright E2E + toHaveScreenshot · Chrome DevTools MCP perf      │
└────────────────────────────────────────────────────────────────────────────────────┘
```

**Why Next.js is recommended over the spike's Vite** (decision D-3, still open):
- Marketing and SEO pages (location, amenities, unit-type pages) benefit from static pre-rendered routes.
- R3F 9 + Next 16 static export: the versions line up per release notes (R3F 9.8 supports React 19.3; Next 16.4 ships React 19.3 features). To be confirmed in Phase 4a.
- The `blender-web-3d` skill targets this shape.

Vite + React is an equally valid, simpler choice if SEO pages are not wanted. The spike's vanilla three.js modules (`registeredCamera.js`, `proxies.js`, `ctx.js`) are ported into R3F hooks either way.

## 6. Constraints that apply to the product (builder-independent)

| Constraint | Handling |
|---|---|
| No builder data | Availability, prices and payment plan hidden. Unit numbering and count marked provisional. Façade and dimensions from our reconstruction, with confidence tags |
| Copyright of official renders and plans | We render our own imagery. Plans are **redrawn** by us. Whether reproducing plan *content* and using the project name and brand needs permission is a launch-gate question (D-10), not a build blocker |
| Public launch compliance | The RERA registration number must be shown on an advertised project. [As] It may be found on the public GujRERA portal without the builder; verify before launch (D-10) |
| Map / data licences | OSM/ODbL credits; building-data credits; no Google/Esri imagery |
| Local-only rule | All authoring stays local. Hosting, analytics and lead delivery each need explicit approval when the time comes |
