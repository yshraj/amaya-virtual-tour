# AMAYA production performance audit

Date: 2026-12-17. Target: https://amaya.obliviox.in/ (Vercel, static export). Code: `web/` (Next 16 static export, raw three.js 0.186, no React Three Fiber).
Method: Playwright driving Chrome (real GPU via Metal, headless) against the live site, CDP CPU throttling (4x, 6x) and network throttling, `PerformanceObserver` long tasks, `Profiler` CPU sampling, and the viewer's own `stats().timing` on a local test build (`npm run build:test`, which exposes `window.__liveWalk`). Probe scripts were kept in `/tmp/perf` (not committed). Nothing was pushed or deployed.

## Architecture facts that change the question

- There is no R3F scene. The exterior ("East", "West", towers) is **stills plus pre-rendered MP4 orbit clips** (`media/orbit`, `media/fly`, 1.6 to 3.1 MB each, 239 MB of media in `public/`). "East to West" is two orbit clips played in sequence, not a 3D camera move.
- The only real-time 3D is the **live walkthrough** (`src/lib/live3d/viewer.ts`): plain three.js, baked light maps, KTX2 textures, Meshopt GLBs (shell 5.6 MB, furniture 5.0 MB, light map 4.5 MB UASTC + 0.87 MB ETC1S).
- The deployed site is a plain Vercel `next build`, not `npm run build:release`. Evidence: the production bundle contains `/live3d/` as the model base (the release build rewrites it to `/live3d/v-<hash>/`), and all non-`_next` assets answer `cache-control: public, max-age=0, must-revalidate`.

## Findings, ranked

### F1. Walkthrough entry runs ~1.25 s of synchronous geometry surgery on the main thread (CONFIRMED, FIXED)
- What: when the shell GLB arrives, `processMeshes` repairs the model in JS. `clipStrayBoard` (`src/lib/live3d/ceilingFix.ts`) calls `uncoveredParts` for every leftover ceiling triangle, and that function runs a polygon `subtract` against every horizontal face of the ceiling mesh (thousands), allocating vectors each time.
- Evidence: production CPU profile, top self time `tp` (polygon clip) 646 ms plus its callers 400 ms, under `traverse -> processMeshes`. Bisect with `?fx=` flags on the local build: `shellMs` 1582 ms baseline, **331 ms with `noceil`**, 139 ms with all repairs off. Nothing else in the repair set costs more than ~50 ms (`trimMs` 52 ms).
- Impact: one long task of **1.5 s on this machine (M-series), 6.3 to 6.5 s at 4x CPU throttle**, measured both on production (cold and warm cache) and locally. At that length the page is dead: the loader does not repaint, clicks queue. This is the "3D Walkthrough freezes" report. A warm cache does not help: warm entry on production took 3.1 s at 1x and 9.4 s at 4x CPU, with the same 6.4 s task.
- Fix (implemented): skip faces whose box is clear of the piece before calling `subtract`, and read facing and height from a table built once per face list. Rendered output compared by screenshot in 6 poses (Bedroom 1 tray, vestibule, living): max pixel difference 3 to 9 on single pixels, zero pixels above 8 in 5 of 6. Triangle count falls from 691,840 to 690,312 because the old code split far-away pieces into fragments for no visual effect.
- Verify: `shellMs` and the long-task list in `PERFORMANCE_BENCHMARKS.md`; `npx vitest run` (775 pass, including a new `uncoveredParts` test).
- Remaining: the same repairs still run on every entry and could be baked into the GLB offline (see roadmap R1).

### F2. Rest of walkthrough entry is also main-thread bound (CONFIRMED, NOT YET FIXED)
After F1 the longest task is 0.23 s (1x), 0.93 s (4x), 1.47 s (6x). Remaining contributors from the profile: `getUniforms`/program linking in `renderBufferDirect` (~265 ms, first-render shader compile of 54 programs), PMREM/light-probe generation (`fromCubeRenderTarget`, `probeMaxStepMs` 324 ms at 1x, 654 ms at 4x), GTAO pass setup. `allMs` (entry to final light map) is 1.39 s at 1x, 3.0 s at 4x, 4.3 s at 6x.

### F3. Walkthrough bytes are fetched late and serially (CONFIRMED)
Cold run on production: shell GLB finishes at 3.4 s, furniture at 6.5 s, final light map (`lm2_uastc.ktx2`, 4.5 MB) at 7.7 s; the first long task starts when the shell lands. Total 18.0 MB, 113 requests. `prefetchLiveWalk` exists and is meant to warm the two GLBs from the plan view; the light map is deliberately left out. A deep link or a quick click gets none of this. The loader does report real stages, which is correct, but the entry is 7.4 s cold on a fast link and 14.9 s in a second cold run (variance from the network, not the code).

### F4. No long-lived caching for any non-hashed asset (CONFIRMED)
Production returns `cache-control: public, max-age=0, must-revalidate` for every GLB, KTX2, MP4, WebP and JSON (measured with HEAD requests on 8 URLs). Only `/_next/static/immutable/*` is immutable. Consequences: each repeat visit pays revalidation round trips for 100+ URLs, and the 240 MB of media has no CDN-edge-independent browser caching guarantee. The release script already knows how to hash `/live3d/` (`scripts/live3d-version.mjs`) but production does not use it. Fix needs `vercel.json` headers or the release build in the deploy (roadmap R2). Not changed: this is a production setting.

### F5. East to West: the second hop is not warmed, and warm-ups compete with each other (CONFIRMED on throttled link)
`usePreloadNeighbours` warms only the two adjacent clips. West from East is two hops (`L0_fwd` then `L1_fwd`); `L1_fwd` was requested 6.2 s after load on a fast link. Meanwhile `usePreloadSettled` warms `L_loc0_fwd`, `L_BALC_fwd`, `L_TOP_fwd` (Location and gallery clips, 2 to 3 MB each) before the neighbours finish. Measured at 12 Mbit/s with 4x CPU: **West was requested ~2 s after settle and the clip appeared 2.66 s after the click**, the full move took 11.6 s, with a 368 ms frame gap. On a fast link the same click starts in 5 ms and finishes in 4.6 s (authored clip length). On a ~1.6 Mbit/s link the intro clip alone (3.45 MB) takes ~17 s; the full run was cut off at 120 s, so the slow-link East to West number is **not measured**.
The code already shows a cue after 250 ms and a skip button, so this is a visible wait, not a frozen screen. The "frozen screen" report for East to West is not reproduced as a main-thread block: the longest task during exterior navigation was 61 to 86 ms.
Prefetch total during a normal session: 44.6 MB in 74 requests over 20 s, including opposite-side clips the buyer may never use.

### F6. Not reproduced or not measured
- Exiting and re-entering the walkthrough, rapid repeated clicks, long-session memory growth, and phone hardware: not measured in this pass. Heap after entering the walkthrough was 157 MB; exterior heap 40 MB.
- GPU memory: the viewer reports 72 textures, 69 MB texture memory (52.5 MB compressed), 83 draw calls, 690k triangles, 54 programs at dpr 1 on the local build. Real-device GPU memory was not available.
- Headless Chrome with software GL (SwiftShader) never finished the lighting stage in 120 s; that run is discarded as unrepresentative.
