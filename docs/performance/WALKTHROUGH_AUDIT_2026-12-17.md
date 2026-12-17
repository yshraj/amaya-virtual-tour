# Walkthrough bug and performance audit, second pass (2026-12-17)

Scope: the whole walkthrough path (exterior clips, route entry, model load, repairs, playback, transitions, cleanup), starting from local commit `de8560e` (not pushed). All changes are local and uncommitted.

**Real hardware was not available.** Every "slow network", "CPU throttled" and "low power" number below is simulated with Chrome DevTools Protocol throttling on an Apple Silicon Mac (headless Chrome, real Metal GPU). No phone, no integrated-GPU laptop and no production (Vercel) run was made in this pass. Production numbers in the earlier audit documents are unchanged and are not mixed with these.

Method: Playwright driving Chrome against two local static exports served by `scripts/serve-static.mjs`: `out-before` (the tree at `de8560e`) and `out-after` (with this pass's changes). Network throttle is applied before the page loads (the first attempt in this pass applied it after the intro and measured nothing useful; those numbers were discarded). Probe scripts were kept in `/tmp/perf` (`nav.mjs`, `entry.mjs`, `cycle.mjs`, `rapid.mjs`, `ctx.mjs`), not committed.

## Confirmed bugs

| # | Bug | Root cause | Status | Test |
|---|-----|-----------|--------|------|
| B1 | A failed or truncated **furniture** download left the buyer in an empty home with a "soft lighting" notice | `bgDone` in `viewer.ts` caught the error, logged it and resolved `ready`, so `LiveWalk` entered the walk as if it had loaded | Fixed: one retry after 1.5 s, then `ready` rejects and the page opens the photo walkthrough (also on the lift-ride path, which had no rejection handler) | `live-resilience.spec.ts`: "keeps failing", "fails once" (fails on `out-before`) |
| B2 | **WebGL context loss** was not handled: the canvas went black and stayed so | no `webglcontextlost` listener in the live viewer | Fixed: the viewer reports the loss (never after its own dispose), the page builds a new viewer; a third loss within 60 s opens the photo walkthrough | "lost GL context" (fails on `out-before`) |
| B3 | Three throwaway **WebGL2 contexts per walkthrough entry** (4 contexts counting the viewer's) | `webgl2Available()` created a new context on each call and three `useState` initialisers call it. Contexts stay alive until GC, and browsers cap live contexts at about 16 | Fixed: answer cached for the page, probe context released at once | `webgl-probe.test.ts` |
| B4 | `abortWarmClips()` left the aborted promise in the clip cache until its rejection was processed, so a request in that gap received the **aborted** promise and failed | `abortWarmClips` only called `abort()`; the cache entry was removed in an async `catch`. The same async `catch` could also delete a newer entry for the same URL | Fixed: entry removed synchronously, late failure only removes its own entry | `clip-cache.test.ts` "late failure of an old fetch" (fails before the fix) |
| B5 | **Every clip blob stayed in memory for the whole visit** (up to 239 MB of media, 2 to 3 MB per clip) | `loadClip` never evicted or revoked | Fixed: LRU of 14 clips, a clip asked for in the last 30 s is never revoked (it may be playing); evicted URLs are revoked | `clip-cache.test.ts` (4 tests) |
| B6 | Back during the 0.24 s exit fade ran `onExit` a second time after the walk had left | the two exit timers in `LiveWalk` were never cleared on unmount | Fixed: timers cleared on unmount | Not unit-testable without a DOM environment (the project has none); covered only by reading the code. **Not claimed as tested** |
| B7 | Background clip warm-up raced: Location pull-up and gallery clips were requested while the two neighbour clips were still downloading, and the settled chain kept starting downloads after the buyer had moved on | `usePreloadSettled` started the pull-up 0.9 s after settling and the rest in parallel | Fixed: ranked chain, see below | `clip-cache.test.ts` "settled warm-up order" |

Looked at and found correct (no change): viewer `dispose()` (cancels the frame loop, disconnects the resize observer, frees geometry, materials, textures, probe environments, listeners, forces context loss); `bail()` on abort during load; five enter/exit cycles leave the JS heap flat and one canvas; rapid clicking (120 random dock clicks at 4x CPU, 40 at 1.6 Mbit) never left the engine stuck and raised no page errors; tab freeze and resume keeps 60 fps and clears held keys; reduced motion skips the poster dissolve.

## Performance changes and measurements

### P1. Ranked clip warm-up (exterior)

Order is now: both neighbours, then the Location pull-up, then the second hop (`L1_fwd`, `L2_rev` from East), then the gallery clips, one at a time after the neighbours. Tiers: Save-Data or 2G none, 3G or `deviceMemory <= 4` neighbours only, else full. The reverse clip the engine fetched after every move is now a cancellable warm fetch.

Simulated conditions: Chrome 1x CPU, local build, CDP network throttle applied before load. Single runs.

| Case | Before | After |
|---|---|---|
| 1.6 Mbit, 150 ms latency: both neighbour clips complete | 39.6 s | **29.4 s** (the pull-up no longer shares the link) |
| 1.6 Mbit: East to West, wait before the second leg's clip cue | 6.2 s after the first leg (cue at 4.2 s in the after run); both end in the 6 s crossfade fallback | unchanged in effect. The second hop starts after the neighbours and the pull-up (45 s), so it is not there at a click at 40 s. **No improvement claimed at 1.6 Mbit**: 5 MB of two hops cannot arrive in 6 s on 200 KB/s |
| 12 Mbit, 4x CPU: East to West first click, wait on the second leg | 1.3 s cue shown, total move 5.7 s | **0 s wait**, total 4.4 s (authored length) |
| 12 Mbit, 4x CPU: West back to East | 1.6 s wait, total 5.8 s | **0.02 s**, total 4.3 s |
| 12 Mbit, 4x CPU: all warmed clips done | 10.6 s | 14.6 s (the second hop, 4.5 MB, is now fetched in addition; the bytes are useful, not wasted) |
| Bytes in the 12 Mbit run (mp4 only) | 30.4 MB, 13 requests | 27.5 MB, 13 requests |

An attempt to also cancel stale warm downloads whenever the buyer moves to a new side was measured and **rejected**: in 40 rapid clicks at 1.6 Mbit it re-downloaded one clip (7 requests and 4.7 MB against 5 and 2.4 MB). That abort was removed again.

### P2. Bounded clip cache (B5)
Memory effect of blob URLs is held by the browser process, not the JS heap, so the JS heap probe does not show it: 120 rapid clicks left the JS heap at 26 to 28 MB before and after. The bound is covered by unit tests, not by a browser memory measurement. In a normal session the orbit alone is 8 clips, so the bound only matters once the buyer has also opened Location and gallery views.

### P3. Walkthrough entry (local build, 1x CPU, no network throttle)
No change expected and none found: `allMs` 1388 ms before, 1356 ms after; longest main-thread task 244 ms before, 253 ms after; entry to first live frame 1.74 s before, 1.72 s after. Two fewer WebGL contexts are created per entry (4 before, 2 after: one capability probe and the viewer's own, counted with a `getContext` wrapper).

### P4. Walkthrough entry at 1.6 Mbit (simulated, after build)
Entry took **106 s**: prepare 4 s, rooms (shell GLB 6.5 MB) at 14.7 s to 47.9 s, furniture (7.1 MB) to 83.2 s, lighting (final light map 4.5 MB) to 106 s. Total 21 MB, 113 requests. Longest task 242 ms. Duplicates: `icon.svg` twice, nothing else. The loader reports real stages and the photo walkthrough is offered throughout, so this is a wait, not a freeze. No change made: entering before the 4.5 MB final light map (25 % of the wait) would change the visual state the buyer first sees, which is a product decision (see recommendations).

### Long session, repeated entry (local, 1x CPU, six enter/exit cycles, after build)
| Cycle | enter ms | JS heap MB (after GC) | heap after exit MB | textures | geometries | programs | fps | longest task ms |
|---|---|---|---|---|---|---|---|---|
| 0 | 2870 | 127 | 105 | 72 | 89 | 57 | 60 | 235 |
| 5 | 2758 | 134 | 107 | 72 | 89 | 57 | 60 | 216 |

JS heap grows about 0.4 MB per cycle after exit (noise level), GPU object counts are constant, one live canvas. Real GPU memory was not measurable. (WebGL contexts created per cycle: 4 before B3, measured in that table's run; 2 after B3, measured separately with the context probe.)

## Validation
See the final report for the full run (unit, typecheck, builds, Playwright smoke and extended on desktop, laptop and phone projects). There is no ESLint configuration in `web/`, so lint was not run.

## Caching and deployment (documented only, nothing applied)

Findings from the repository (no request was made to production in this pass; the production header behaviour below is from the 2026-12-17 audit, F4):

- There is **no `vercel.json`** and no `_headers` file in the repository. Vercel's defaults apply.
- Content-hashed (safe for `immutable`): everything under `/_next/static/` in every build; in the **release build only** (`npm run build:release`), `/live3d/v-<hash>/` (the GLBs, KTX2 files, `nav.json`, `env_multi.jpg`, transcoder, audio). A plain `next build` (what production runs, per the earlier audit) writes `/live3d/` without the hash.
- **Not hashed**: `/media/**` (239 MB of clips, stills, posters), `/renders`, `/data`, `/models`, all HTML and the `__next.*.txt` files. Their names do not change when the content does, so `immutable` is not safe for them.
- Local `serve-static.mjs` sends `no-store` for all non-hashed files and immutable for the two hashed families; it is a test server, not a model of Vercel.

Recommended (needs owner approval, not applied):
1. Deploy `build:release` output so `/live3d/v-<hash>/` is used, and add `headers` in `vercel.json`: `/_next/static/(.*)` and `/live3d/v-(.*)` get `public, max-age=31536000, immutable`. Effect: a repeat walkthrough entry needs no network and no revalidation round trips (about 100 URLs per entry).
2. `/media/(.*)`, `/renders/(.*)`, `/data/(.*)`: `public, max-age=86400, stale-while-revalidate=604800`. Effect: repeat visits and evicted clips (B5) are served from the browser cache; a replaced clip shows within a day. Hashing media names in the release script would allow `immutable` later.
3. HTML and `__next.*.txt`: keep `max-age=0, must-revalidate` (the Vercel default), so a deploy is picked up at once.
4. Offer buyers on a measured slow link (for example `effectiveType` 3g or below, or a first-shell download slower than a set rate) entry once furniture is in, with the provisional light map, upgrading in the background. At 1.6 Mbit this removes 22 s of the 106 s wait. This changes what the buyer first sees, so it needs a decision.

## Remaining issues and untested conditions
- No real phone, no integrated-GPU laptop, no production measurement in this pass. Phone viewports were exercised only through the Playwright `phone` project (Pixel 7 emulation), where the walkthrough is the photo panorama by design.
- Software-GL (SwiftShader) behaviour was not retested; the earlier audit found it never completed.
- At 1.6 Mbit, East to West will still show the loading cue and then crossfade: the clips are 2.4 MB each.
- The walk entry still runs about 330 ms of repair work on the main thread (roadmap R1) and 54 shader programs link on the first frame (R6). Not changed.
- B6 (exit timers) has no automated test.
- A rebuilt viewer after context loss opens in the room the URL named at entry, not where the walker stood.

## Cold-start freeze on "Step inside" (second follow-up)

**Symptom.** After "Step inside" the building view stayed on screen, with the breadcrumb already reading "Walkthrough", for several seconds. The loading screen appeared only afterwards.

**Root cause.** `LiveWalk.tsx` hid the loader while a lift ride was wanted (`phase === "loading" && wantLift && !slow && !stalled`) and held the parent's view bridge until the cab was ready (cap `LIFT_BRIDGE_CAP_MS`, 5 s). So until the shell GLB (about 16 MB) had downloaded and rendered, the buyer saw the unchanged old view. The loader showed only at the 8 s "slow" message. It was not main-thread work: the longest click-time task was 0.27 s.

**Evidence** (`web/scripts/perf/cold-entry-probe.mjs`, fresh Chrome context, 1440x900, `out-release`):

| Link | Click to loader (before) | Click to loader (after) | Click to lift / cab | Click to interactive |
|---|---|---|---|---|
| Unthrottled (local) | not shown (cab at 0.76 s) | 11 ms | 0.76 s | 15.8 s |
| 12 Mbit simulated, cold | not shown for 6.7 s (screenshot at 3 s shows the old tower view) | 9 ms | 6.7 s | 21.7 s |
| Production, unthrottled | not shown (cab at 2.0 s) | not re-measured, needs a deploy | 2.0 s | 17.1 s |

**Fix.** The loader renders from the first commit whenever the walk is loading, and the bridge is released at once. Removed `LIFT_BRIDGE_CAP_MS` and the `is-lift-wait` styling. No delay or fake progress was added; the loader shows the real stage and bytes.

**Test.** `tests/e2e/smoke/cold-entry.spec.ts`: loader within 100 ms at 6 Mbit (measured 8 ms), photo-walkthrough exit available, main thread free, walk still reaches the cab.

**Not covered.** The other entry button, "Walk in 3D" on the panorama, goes through the same component with no lift (`wantLift` false), so it already showed the loader at once. I did not time it separately. First-frame and interactive times are unchanged by this fix, since it changes what is shown during the wait, not the wait.
